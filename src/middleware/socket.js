const socketIo = require('socket.io');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const User = require('../models/User');
const Message = require('../models/Message');
const Match = require('../models/Match');
const Notification = require('../models/Notification');
const CreditLog = require('../models/CreditLog');
const Admin = require('../models/Admin');
const { initializeNotificationService, sendNewMessageNotification } = require('./sendNotification');
const aiService = require('../services/aiService');
const { cleanMessageContent } = require('../utils/textCleaner');
const { getLocalizedText, getUserLocale } = require('../utils/localization');
const callManager = require('../services/CallManager');

class SocketManager {
  constructor(server) {
    this.io = socketIo(server, {
      cors: {
        origin: [
          process.env.FRONTEND_URL || "https://speedylive.app",
          "https://speedylive.app",
          "https://admin.speedylive.app",
          "http://10.0.2.2:3000", // Android emulator
          "http://127.0.0.1:3000"
        ],
        methods: ["GET", "POST"],
        credentials: true,
        allowedHeaders: ["Content-Type", "Authorization"]
      },
      allowEIO3: true, // Enable Engine.IO v3 compatibility
      pingTimeout: 60000,
      pingInterval: 25000,
      transports: ['websocket', 'polling']
    });

    this.connectedUsers = new Map(); // userId -> socketId
    this.userSockets = new Map(); // socketId -> userId
    this.typingUsers = new Map(); // matchId -> Set of userIds

    // Initialize notification service with this socket manager
    this.notificationService = initializeNotificationService(this);

    this.setupMiddleware();
    this.setupEventHandlers();
  }

  setupMiddleware() {
    // Authentication middleware
    this.io.use(async (socket, next) => {
      try {
        const token = socket.handshake.auth.token || socket.handshake.headers.authorization?.replace('Bearer ', '');
        const isAdmin = socket.handshake.auth.isAdmin === true || socket.handshake.auth.isAdmin === 'true';

        if (!token) {
          return next(new Error('Authentication error: No token provided'));
        }

        const decoded = jwt.verify(token, process.env.JWT_SECRET);

        if (isAdmin) {
          // Admin authentication
          const admin = await Admin.findById(decoded.id).select('-password');
          
          if (!admin || !admin.isActive) {
             // Fallback: try finding as User if Admin not found (in case isAdmin flag was sent mistakenly)
             // But strictly speaking, if isAdmin is sent, we expect an Admin.
             // Let's keep it strict for security.
             return next(new Error('Authentication error: Admin not found or inactive'));
          }

          socket.userId = admin._id.toString();
          socket.user = admin; // standardized as socket.user for convenience, or use socket.admin
          socket.isAdmin = true;
          next();
        } else {
          // User authentication
          const user = await User.findById(decoded.userId).select('-password');

          if (!user || user.isBanned) {
            return next(new Error('Authentication error: User not found or banned'));
          }

          socket.userId = user._id.toString();
          socket.user = user;
          socket.isAdmin = false;
          next();
        }
      } catch (error) {
        console.error('Socket auth error:', error);
        next(new Error('Authentication error: Invalid token'));
      }
    });
  }



  setupEventHandlers() {
    this.io.on('connection', async (socket) => {
      // Handle Admin Connection
      if (socket.isAdmin) {
        socket.join('admin_room');
        console.log(`Admin connected: ${socket.userId}`);
        
        // Emit initial stats to this admin
        this.emitAdminStats(socket.id);
        
        socket.on('get_admin_stats', () => {
            this.emitAdminStats(socket.id);
        });

        socket.on('disconnect', () => {
           console.log(`Admin disconnected: ${socket.userId}`);
        });
        return;
      }



      // Store user connection
      this.connectedUsers.set(socket.userId, socket.id);
      this.userSockets.set(socket.id, socket.userId);

      // Update user's online status
      this.updateUserOnlineStatus(socket.userId, true);

      // Join user to their personal room for notifications
      socket.join(`user:${socket.userId}`);

      // Broadcast online status to user's matches
      try {
        const matches = await Match.find({
          $or: [
            { senderId: socket.userId },
            { receiverId: socket.userId }
          ],
          status: 'matched'
        });

        const eventData = {
          userId: socket.userId,
          lastSeen: null,
        };

        matches.forEach(match => {
          socket.to(`match:${match._id}`).emit('user_online', eventData);
        });


      } catch (error) {
        console.error('Error broadcasting online status:', error);
      }

      // Automatically start listening for matches when user connects
      this.startMatchListening(socket);

      // Handle joining match rooms
      socket.on('join_match', async (data) => {
        try {
          const matchId = typeof data === 'string' ? data : data.matchId;

          if (!matchId) {
            console.error('No matchId provided for join_match');
            return;
          }

          const match = await Match.findById(matchId);
          if (match && match.senderId && match.receiverId &&
            (match.senderId.toString() === socket.userId || match.receiverId.toString() === socket.userId)) {
            socket.join(`match:${matchId}`);


            // Automatically load messages when joining the room
            try {
              const messages = await Message.find({ matchId: matchId })

                .sort({ createdAt: 1 })
                .limit(20); // Load last 50 messages

              socket.emit('messages_loaded', {
                matchId,
                messages,
                success: true
              });


            } catch (messageError) {
              console.error('Error loading messages:', messageError);
              socket.emit('messages_loaded', {
                matchId,
                messages: [],
                success: false,
                error: 'Failed to load messages'
              });
            }
          } else {

          }
        } catch (error) {
          console.error('Error joining match room:', error);
        }
      });


      // Handle leaving match rooms
      socket.on('leave_match', (data) => {
        const matchId = typeof data === 'string' ? data : data.matchId;
        socket.leave(`match:${matchId}`);

      });

      // Handle explicit load messages request
      socket.on('load_messages', async (data) => {
        try {
          const { matchId, page = 1, limit = 50 } = data;

          if (!matchId) {
            socket.emit('messages_loaded', {
              matchId: null,
              messages: [],
              success: false,
              error: 'No matchId provided'
            });
            return;
          }

          // Verify user has access to this match
          const match = await Match.findById(matchId);
          if (!match || !(match.senderId.toString() === socket.userId || match.receiverId.toString() === socket.userId)) {
            socket.emit('messages_loaded', {
              matchId,
              messages: [],
              success: false,
              error: 'Unauthorized access to match'
            });
            return;
          }

          const skip = (page - 1) * limit;
          const messages = await Message.find({ matchId: matchId })

            .sort({ createdAt: -1 }) // Latest first for pagination
            .skip(skip)
            .limit(limit);

          // Reverse to get chronological order
          messages.reverse();

          socket.emit('messages_loaded', {
            matchId,
            messages,
            page,
            hasMore: messages.length === limit,
            success: true
          });


        } catch (error) {
          console.error('Error loading messages:', error);
          socket.emit('messages_loaded', {
            matchId: data.matchId,
            messages: [],
            success: false,
            error: 'Failed to load messages'
          });
        }
      });

      // Handle typing indicators
      socket.on('typing_start', async (data) => {
        try {
          const { matchId } = data;
          const match = await Match.findById(matchId);

          if (match && (match.senderId.toString() === socket.userId || match.receiverId.toString() === socket.userId)) {
            if (!this.typingUsers.has(matchId)) {
              this.typingUsers.set(matchId, new Set());
            }
            this.typingUsers.get(matchId).add(socket.userId);

            // Get other user's ID and socket
            const otherUserId = match.senderId.toString() === socket.userId ? match.receiverId.toString() : match.senderId.toString();
            const otherUserSocketId = this.connectedUsers.get(otherUserId);

            // Notify other user in the match using socket ID
            if (otherUserSocketId) {
              this.io.to(otherUserSocketId).emit('typing_start', {
                userId: socket.userId,
                matchId,
                isTyping: true,
              });

            }
          }
        } catch (error) {
          console.error('Error handling typing start:', error);
        }
      });

      socket.on('typing_stop', async (data) => {
        try {
          const { matchId } = data;
          const match = await Match.findById(matchId);

          if (match && (match.senderId.toString() === socket.userId || match.receiverId.toString() === socket.userId)) {
            if (this.typingUsers.has(matchId)) {
              this.typingUsers.get(matchId).delete(socket.userId);
              if (this.typingUsers.get(matchId).size === 0) {
                this.typingUsers.delete(matchId);
              }
            }

            // Get other user's ID and socket
            const otherUserId = match.senderId.toString() === socket.userId ? match.receiverId.toString() : match.senderId.toString();
            const otherUserSocketId = this.connectedUsers.get(otherUserId);

            // Notify other user in the match using socket ID
            if (otherUserSocketId) {
              this.io.to(otherUserSocketId).emit('typing_stop', {
                userId: socket.userId,
                matchId,
                isTyping: false,
              });

            }
          }
        } catch (error) {
          console.error('Error handling typing stop:', error);
        }
      });

      // Handle message read status
      socket.on('mark_messages_read', async (data) => {
        try {
          const { matchId } = data;
          const match = await Match.findById(matchId);

          if (match && (match.senderId.toString() === socket.userId || match.receiverId.toString() === socket.userId)) {
            await Message.updateMany(
              {
                matchId: matchId,
                senderId: { $ne: socket.userId },
                isRead: false
              },
              {
                isRead: true,
                readAt: new Date()
              }
            );

            // Notify other user that messages were read
            socket.to(`match:${matchId}`).emit('messages_read', {
              matchId,
              readBy: socket.userId,
              readAt: new Date(),
            });
          }
        } catch (error) {
          console.error('Error marking messages as read:', error);
        }
      });

      // Handle user presence updates
      socket.on('update_presence', async (data) => {
        try {
          const { isOnline } = data;
          const now = new Date();

          await User.findByIdAndUpdate(socket.userId, {
            isOnline,
            lastSeen: now,
          });

          // Broadcast presence update to user's matches
          const matches = await Match.find({
            $or: [
              { senderId: socket.userId },
              { receiverId: socket.userId }
            ],
            status: 'matched'
          });

          const eventData = {
            userId: socket.userId,
            lastSeen: isOnline ? null : now.toISOString(),
          };

          matches.forEach(match => {
            const eventName = isOnline ? 'user_online' : 'user_offline';
            socket.to(`match:${match._id}`).emit(eventName, eventData);
          });


        } catch (error) {
          console.error('Error updating presence:', error);
        }
      });

      // Handle message sending via socket
      socket.on('send_message', async (data) => {
        try {
          const { matchId, receiverId, content, type = 'text', metadata } = data;

          if (!matchId || !receiverId || !content) {
            console.error('Missing required fields for send_message');
            return;
          }

          let finalContent = content;
          let finalMetadata = metadata || {};
          if (type === 'text') {
            const PRIVACY_PATTERNS = [
              /(\+?90|0)?\s?5\d{2}\s?\d{3}\s?\d{2}\s?\d{2}/g,
              /\+?\d{7,15}/g,
              /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Z]{2,}\b/gi,
              /\b\d{11}\b/g,
              /\b[A-Z]{2}\d{2}[A-Z0-9]{11,30}\b/g,
              /\b(mah\.?|sok\.?|cad\.?|no:?|apt\.?)\b/gi
            ];
            function sanitizeSensitive(text) {
              const userLocale = getUserLocale(socket.user);
              const redactedLabel = getLocalizedText('privacy_redacted', userLocale);
              let clean = text;
              for (const regex of PRIVACY_PATTERNS) {
                clean = clean.replace(regex, `**[${redactedLabel}]**`);
              }
              return clean;
            }
            const sanitized = sanitizeSensitive(finalContent).trim();
            const isPrivacyFiltered = sanitized !== finalContent;
            finalContent = sanitized;
            finalMetadata = { ...finalMetadata, privacyFiltered: isPrivacyFiltered };
          }

          // Verify match exists and user is authorized
          const match = await Match.findById(matchId);
          if (!match || (match.senderId.toString() !== socket.userId && match.receiverId.toString() !== socket.userId)) {
            console.error(`User ${socket.userId} not authorized for match ${matchId}`);
            return;
          }

          const resolvedReceiverId = (receiverId && mongoose.Types.ObjectId.isValid(receiverId))
            ? receiverId
            : ((match.senderId.toString() === socket.userId) ? match.receiverId : match.senderId);


          // Create message
          const message = new Message({
            matchId,
            senderId: socket.userId,
            receiverId: resolvedReceiverId,
            content: finalContent,
            messageType: type,
            metadata: finalMetadata,
            isDelivered: true,
            deliveredAt: new Date(),
          });

          await message.save();

          // Populate message for response
          const populatedMessage = await Message.findById(message._id)
            .populate('senderId', 'name profileImages email')
            .populate('receiverId', 'name profileImages email');

          // Handle boost messages differently
          let newChatLifetime;
          if (type === 'boost' && metadata?.isBoostMessage) {
            // Boost message - extend chat lifetime by 24 hours
            const twentyFourHoursFromNow = new Date(Date.now() + 24 * 60 * 60 * 1000);
            const dateTimeNow = Date.now();
            const currentMatch = await Match.findById(matchId);

            if (currentMatch.chatLifetime && currentMatch.chatLifetime > dateTimeNow) {
              // Chat is still active, add 24 hours to current lifetime
              newChatLifetime = new Date(currentMatch.chatLifetime.getTime() + 24 * 60 * 60 * 1000);
            } else {
              // Chat is expired or no lifetime set, set to 24 hours from now
              newChatLifetime = twentyFourHoursFromNow;
            }

            // Deduct 1 boost from user's boost count
            try {
              const User = require('../models/User');
              const sender = await User.findById(socket.userId);
              if (sender && sender.boosts > 0) {
                sender.boosts = sender.boosts - 1;
                await sender.save({ validateBeforeSave: false });

              } else {

              }
            } catch (error) {
              console.error('Error deducting boost:', error);
            }


          } else {
            // Regular message - extend chat lifetime by 5 minutes
            const fiveMinutesFromNow = new Date(Date.now() + 5 * 60 * 1000);
            const currentMatch = await Match.findById(matchId);
            newChatLifetime = new Date(Math.max(
              currentMatch.chatLifetime?.getTime() || 0,
              fiveMinutesFromNow.getTime()
            ));

          }

          await Match.findByIdAndUpdate(matchId, {
            lastMessage: {
              content: message.content,
              senderId: message.senderId,
              sentAt: message.createdAt
            },
            lastMessageAt: message.createdAt,
            chatLifetime: newChatLifetime,
            isActive: true // Reactivate if expired
          });

          if (!(type === 'boost' && metadata?.isBoostMessage)) {
            try {
              const User = require('../models/User');
              const sender = await User.findById(socket.userId);
              if (sender) {
                const excludedCallEvents = new Set([
                  'call_busy',
                  'call_dialed',
                  'call_ended',
                  'call_missed',
                  'call_no_answer',
                  'call_rejected',
                  'call_unreachable',
                  'calling'
                ]);

                let shouldDeduct = true;
                let amountToDeduct = 10;
                let actionType = 'message_send';

                if (type && type.startsWith('call_')) {
                  if (excludedCallEvents.has(type)) {
                    shouldDeduct = false;
                  } else if (type === 'call_accepted') {
                    const remoteConfigService = require('../services/remoteConfigService');
                    const videoPrice = await remoteConfigService.getValue('videoCallPrice', 50);
                    const voicePrice = await remoteConfigService.getValue('voiceCallPrice', 30);
                    const callType = (metadata?.callType || '').toLowerCase();
                    const isVideo = callType.includes('video');
                    amountToDeduct = isVideo ? Number(videoPrice) : Number(voicePrice);
                    actionType = isVideo ? 'call_video' : 'call_voice';
                  } else {
                    shouldDeduct = false;
                  }
                } else {
                  const remoteConfigService = require('../services/remoteConfigService');
                  if (type === 'image' || type === 'video') {
                    const imagePriceRaw = await remoteConfigService.getValue('imagePrice', 10);
                    amountToDeduct = Number(imagePriceRaw) || 0;
                    actionType = 'message_image';
                  } else if (type === 'voice') {
                    const voicePriceRaw = await remoteConfigService.getValue('voicePrice', 10);
                    amountToDeduct = Number(voicePriceRaw) || 0;
                    actionType = 'message_voice';
                  } else {
                    const messagePriceRaw = await remoteConfigService.getValue('messagePrice', 10);
                    amountToDeduct = Number(messagePriceRaw) || 0;
                    actionType = 'message_text';
                  }
                }

                if (shouldDeduct && amountToDeduct > 0) {
                  const balanceBefore = sender.credit;
                  const newBalance = Math.max(0, balanceBefore - amountToDeduct);
                  if (newBalance !== balanceBefore) {
                    sender.credit = newBalance;
                    await sender.save();
                    await CreditLog.create({
                      userId: sender._id,
                      action: actionType,
                      amount: amountToDeduct,
                      balanceBefore,
                      balanceAfter: sender.credit,
                      context: { matchId, messageId: message._id, callType: metadata?.callType }
                    });

                    try {
                      const remoteConfigService = require('../services/remoteConfigService');
                      const threshold = await remoteConfigService.getValue('lowCreditThreshold', 30);
                      const alwaysShowRaw = await remoteConfigService.getValue('lowCreditAlwaysShow', true);
                      const alwaysShow = String(alwaysShowRaw).toLowerCase() === 'true';
                      const numericThreshold = Number(threshold) || 30;
                      if (this.notificationService) {
                        if (alwaysShow) {
                          if (sender.credit <= numericThreshold) {
                            await this.notificationService.sendLowCreditNotification(sender, sender.credit);
                          }
                        } else {
                          if (sender.credit === numericThreshold) {
                            await this.notificationService.sendLowCreditNotification(sender, sender.credit);
                          }
                        }
                      }
                      if (sender.credit === 0 && (sender.subscribeStatus === 'None' || !sender.subscribeStatus)) {
                        try {
                          const triggerService = require('../services/triggerService');
                          await triggerService.createCreditDepletedCampaignTriggers(socket.userId);

                          const remoteConfigService = require('../services/remoteConfigService');
                          const cfg = await remoteConfigService.getValues({
                            creditDepletedImmediateCallEnabled: true,
                            creditDepletedImmediateCallDelaySeconds: 30,
                            creditDepletedImmediateCallIgnorePreviousMediaCheck: true,
                          });

                          const enabled = String(cfg.creditDepletedImmediateCallEnabled).toLowerCase() === 'true';
                          const ignorePreviousMediaCheck = String(cfg.creditDepletedImmediateCallIgnorePreviousMediaCheck).toLowerCase() === 'true';
                          const delaySeconds = Number(cfg.creditDepletedImmediateCallDelaySeconds);
                          const delayMs = Math.max(0, Number.isFinite(delaySeconds) ? delaySeconds : 30) * 1000;

                          if (enabled) {
                            setTimeout(async () => {
                              try {
                                await triggerService.sendCreditDepletedImmediateCall(socket.userId, {
                                  ignorePreviousMediaCheck,
                                });
                              } catch (callErr) {
                                console.error('Error sending credit depleted immediate call:', callErr);
                              }
                            }, delayMs);
                          }
                        } catch (e) { }
                      }
                    } catch (notifyErr) {
                      console.error('Error sending low credit notification:', notifyErr);
                    }
                  }
                }
              }
            } catch (creditError) {
              console.error('Error deducting credit:', creditError);
            }
          }

          // Emit to receiver using socket ID
          const receiverSocketId = this.connectedUsers.get(resolvedReceiverId.toString());
          if (receiverSocketId) {
            this.io.to(receiverSocketId).emit('message_created', populatedMessage);
          }

          // Emit to admin room for live monitoring
          this.io.to('admin_room').emit('admin_new_message', populatedMessage);

          // Also emit to sender to confirm message was sent successfully
          socket.emit('message_created', populatedMessage);


          // Send push notification if receiver is not online
          if (!receiverSocketId && this.notificationService) {
            try {
              const { sendNewMessageNotification } = require('./sendNotification');
              await sendNewMessageNotification(
                socket.userId,
                resolvedReceiverId,
                message.content,
                matchId
              );

            } catch (notificationError) {
              console.error('Error sending push notification:', notificationError);
            }
          }


          if (type && (type.includes('call_dialed') || type.includes('calling'))) {


            // CallManager ile arama takibini başlat
            callManager.startCall(message._id.toString(), {
              senderId: socket.userId,
              receiverId: resolvedReceiverId,
              matchId: matchId,
              callType: callManager.getCallType(type),
              socketService: this // Socket referansını geç
            });
          }

          // call_accepted veya call_rejected mesajları için timeout iptal et
          if (type === 'call_accepted' && metadata?.originalMessageId) {

            callManager.handleCallAccepted(metadata.originalMessageId, {
              acceptedBy: socket.userId,
              acceptedAt: new Date()
            });
          } else if (type === 'call_rejected' && metadata?.originalMessageId) {

            callManager.handleCallRejected(metadata.originalMessageId, {
              rejectedBy: socket.userId,
              rejectedAt: new Date()
            });
          }

          // AI Bot kontrolü - Eğer receiver 'other' true ise AI yanıt trigger'ı oluştur
          // Sesli ve görüntülü arama mesajları için AI cevap vermesin
          try {
            const receiver = await User.findById(receiverId);
            if (receiver && receiver.other === true && aiService.isEnabled()) {
              // Sesli ve görüntülü arama mesajları için AI trigger oluşturma
              if (type === 'text') {
                // TriggerService'i import et
                const triggerService = require('../services/triggerService');

                // 2 dakika sonra AI yanıt verecek trigger oluştur
                await triggerService.createAIMessageResponseTrigger(
                  matchId,
                  receiverId,
                  socket.userId,
                  populatedMessage._id,
                  null
                );
              } else if (type === 'voice') {
                // Voice mesajı için speech-to-text yap
                console.log('🎤 Voice message detected, starting speech-to-text...');

                // Ses dosyası URL'sini al (metadata'dan veya content'ten)
                const audioUrl = metadata?.url || metadata?.audioUrl || content;

                if (audioUrl && typeof audioUrl === 'string' && audioUrl.startsWith('http')) {
                  try {
                    // Kullanıcının dil tercihini al
                    const senderUser = await User.findById(socket.userId).select('deviceLocale');
                    const userLocale = (senderUser?.deviceLocale || 'tr').split('-')[0] || 'tr';

                    // Speech-to-text dönüşümü yap
                    const transcribedText = await aiService.speechToText(audioUrl, userLocale);

                    if (transcribedText) {
                      console.log(`✅ Voice message transcribed: "${transcribedText.substring(0, 50)}..."`);

                      // Mesaj metadata'sını güncelle - text alanına transkript ekle
                      const updatedMetadata = {
                        ...populatedMessage.metadata,
                        text: transcribedText,
                        transcribedAt: new Date()
                      };

                      // Mesajı veritabanında güncelle
                      await Message.findByIdAndUpdate(populatedMessage._id, {
                        metadata: updatedMetadata
                      });

                      // Güncellenmiş mesajı al
                      const updatedMessage = await Message.findById(populatedMessage._id);

                      // Her iki tarafa da güncellenmiş mesajı gönder
                      const senderSocketId = this.connectedUsers.get(socket.userId);
                      const receiverSocketId = this.connectedUsers.get(resolvedReceiverId.toString());

                      if (senderSocketId) {
                        this.io.to(senderSocketId).emit('message_updated', updatedMessage);
                      }
                      if (receiverSocketId) {
                        this.io.to(receiverSocketId).emit('message_updated', updatedMessage);
                      }

                      // TriggerService'i import et
                      const triggerService = require('../services/triggerService');

                      // AI yanıt trigger'ı oluştur
                      await triggerService.createAIMessageResponseTrigger(
                        matchId,
                        receiverId,
                        socket.userId,
                        populatedMessage._id,
                        null
                      );

                      console.log('🤖 AI trigger created for voice message');
                    } else {
                      console.warn('⚠️ Speech-to-text returned no text, skipping AI trigger');
                    }
                  } catch (sttError) {
                    console.error('❌ Speech-to-text error:', sttError);
                  }
                } else {
                  console.warn('⚠️ No valid audio URL found in voice message');
                }
              } else {
                // Diğer mesaj tipleri (image, video, vb.) için şimdilik AI trigger oluşturma
              }
            }
          } catch (aiError) {
            console.error('AI Bot Trigger Error:', aiError);
          }

        } catch (error) {
          console.error('Error sending message via socket:', error);

        }
      });

      // Handle message updates (for viewOnce messages)
      socket.on('update_message', async (data) => {
        try {
          const { messageId, metadata } = data;

          if (!messageId || !metadata) {
            console.error('Missing required fields for update_message');
            return;
          }

          // Find the message and verify user authorization
          const message = await Message.findById(messageId);
          if (!message) {
            console.error(`Message ${messageId} not found`);
            return;
          }

          // Verify user is authorized to update this message (sender or receiver)
          if (message.senderId.toString() !== socket.userId && message.receiverId.toString() !== socket.userId) {
            console.error(`User ${socket.userId} not authorized to update message ${messageId}`);
            return;
          }

          // Update message metadata and get the full updated message with populated fields
          const updatedMessage = await Message.findByIdAndUpdate(
            messageId,
            {
              metadata: { ...message.metadata, ...metadata },
              updatedAt: new Date()
            },
            { new: true }
          );



          // Emit message_updated to both sender and receiver with full message data
          const senderSocketId = this.connectedUsers.get(message.senderId.toString());
          const receiverSocketId = this.connectedUsers.get(message.receiverId.toString());



          // Send to sender if online and different from current user
          if (senderSocketId && message.senderId.toString() !== socket.userId) {
            this.io.to(senderSocketId).emit('message_updated', updatedMessage);

          }

          // Send to receiver if online and different from current user
          if (receiverSocketId && message.receiverId.toString() !== socket.userId) {
            this.io.to(receiverSocketId).emit('message_updated', updatedMessage);

          }

          // Also send back to the user who made the update for confirmation
          socket.emit('message_updated', updatedMessage);

        } catch (error) {
          console.error('Error updating message:', error);
          socket.emit('message_update_error', {
            messageId: data.messageId,
            error: 'Failed to update message'
          });
        }
      });

      // Handle location updates
      socket.on('update_location', async (data) => {
        try {
          const { coordinates, city, country } = data;

          await User.findByIdAndUpdate(socket.userId, {
            location: {
              type: 'Point',
              coordinates,
              city,
              country,
            },
            lastSeen: new Date(),
          });


        } catch (error) {
          console.error('Error updating location:', error);
        }
      });


      // Handle match status queries
      socket.on('get_match_status', async (data) => {
        try {
          const { matchId } = data;
          const match = await Match.findById(matchId)
            .populate('senderId receiverId', 'name profileImage age location');

          if (match && (match.senderId._id.toString() === socket.userId || match.receiverId._id.toString() === socket.userId)) {
            socket.emit('match_status_response', {
              matchId,
              status: match.status,
              isMatched: match.isMatched,
              matchedAt: match.matchedAt,
              match: match
            });
          } else {
            socket.emit('match_status_response', {
              matchId,
              error: 'Match not found or unauthorized'
            });
          }
        } catch (error) {
          console.error('Error getting match status:', error);
          socket.emit('match_status_response', {
            matchId: data.matchId,
            error: 'Server error'
          });
        }
      });



      // Handle disconnection
      socket.on('disconnect', async (reason) => {


        // Clean up typing indicators
        this.typingUsers.forEach((users, matchId) => {
          if (users.has(socket.userId)) {
            users.delete(socket.userId);
            if (users.size === 0) {
              this.typingUsers.delete(matchId);
            }

            // Notify other users that this user stopped typing
            socket.to(`match:${matchId}`).emit('user_typing', {
              userId: socket.userId,
              matchId,
              isTyping: false,
            });
          }
        });

        // Broadcast offline status to user's matches
        try {
          const matches = await Match.find({
            $or: [
              { senderId: socket.userId },
              { receiverId: socket.userId }
            ],
            status: 'matched'
          });

          const eventData = {
            userId: socket.userId,
            lastSeen: new Date().toISOString(),
          };

          matches.forEach(match => {
            socket.to(`match:${match._id}`).emit('user_offline', eventData);
          });


        } catch (error) {
          console.error('Error broadcasting offline status:', error);
        }

        // Remove user from connected users
        this.connectedUsers.delete(socket.userId);
        this.userSockets.delete(socket.id);

        // Update user's online status
        this.updateUserOnlineStatus(socket.userId, false);
      });

      // Handle errors
      socket.on('error', (error) => {
        console.error(`Socket error for user ${socket.userId}:`, error);
      });
    });
  }

  // Emit stats to admins
  emitAdminStats(targetSocketId = null) {
      const stats = {
          onlineUsers: this.connectedUsers.size,
          activeCalls: callManager.getActiveCalls().length,
          activeChats: this.typingUsers.size,
          timestamp: new Date()
      };
      
      if (targetSocketId) {
          this.io.to(targetSocketId).emit('admin_stats', stats);
      } else {
          this.io.to('admin_room').emit('admin_stats', stats);
      }
  }

  async updateUserOnlineStatus(userId, isOnline) {
    try {
      // Get the user BEFORE update to have the previous lastSeen
      const oldUser = await User.findByIdAndUpdate(userId, {
        isOnline,
        lastSeen: new Date(),
      });
      
      // If user is coming online, check for online scenarios
      if (isOnline && oldUser && oldUser.lastSeen) {
        try {
          const onlineScenarioService = require('../services/onlineScenarioService');
          // Don't await this to avoid blocking the socket response/flow
          onlineScenarioService.checkAndTrigger(userId, oldUser.lastSeen).catch(err => {
            console.error('Error in online scenario check:', err);
          });
        } catch (serviceError) {
          console.error('Error initializing online scenario service:', serviceError);
        }
      }
      
      // Notify admins about online count change
      this.emitAdminStats();
      
    } catch (error) {
      console.error('Error updating user online status:', error);
    }
  }

  // Start match listening for a connected user
  async startMatchListening(socket) {
    try {


      // Get user's locale for localization
      const user = await User.findById(socket.userId).select('deviceLocale');
      const userLocale = getUserLocale(user);

      // Send current pending matches if any
      const pendingMatches = await Match.find({
        $or: [
          { senderId: socket.userId, status: 'pending' },
          { receiverId: socket.userId, status: 'pending' }
        ]
      }).populate('senderId receiverId', 'name profileImage age location');

      if (pendingMatches.length > 0) {
        socket.emit('pending_matches', {
          matches: pendingMatches,
          count: pendingMatches.length
        });
      }

      // Send current active matches
      const activeMatches = await Match.find({
        $or: [
          { senderId: socket.userId, status: 'matched' },
          { receiverId: socket.userId, status: 'matched' }
        ]
      }).populate('senderId receiverId', 'name profileImage age location')
        .sort({ matchedAt: -1 });

      socket.emit('active_matches', {
        matches: activeMatches,
        count: activeMatches.length
      });

      // Send match listening status
      socket.emit('match_listening_started', {
        message: getLocalizedText('match_listening_started', userLocale),
        timestamp: new Date()
      });

    } catch (error) {
      console.error('Error auto-starting match listening:', error);
    }
  }

  // Emit new message to match participants
  async emitNewMessage(receiverId, message) {


    // Get receiver's socket ID
    const receiverSocketId = this.connectedUsers.get(receiverId.toString());
    const senderSocketId = this.connectedUsers.get(message.senderId.toString());


    const messagePayload = message;
    let deliveryStatus = {
      receiverDelivered: false,
      senderConfirmed: false
    };

    if (receiverSocketId) {

      try {
        this.io.to(receiverSocketId).emit('message_created', messagePayload);
        deliveryStatus.receiverDelivered = true;

      } catch (error) {
        console.error(`   ❌ ERROR: Failed to deliver message to receiver ${receiverId}:`, error.message);
      }
    } else {

    }


    // Send push notification if user is offline
    try {
      await sendNewMessageNotification(
        message.senderId,
        receiverId,
        message.content,
        message.matchId
      );

    } catch (error) {
      console.error(`   ❌ ERROR: Failed to send push notification to ${receiverId}:`, error.message);
    }
  }

  // Emit messages read notification
  emitMessagesRead(senderId, matchId, readByUserId) {
    // Get sender's socket ID
    const senderSocketId = this.connectedUsers.get(senderId.toString());

    if (senderSocketId) {
      this.io.to(senderSocketId).emit('message_updated', {
        matchId,
        readByUserId,
        readAt: new Date(),
        updateType: 'read'
      });

    }


  }

  // Emit message update (edit, delete, reaction)
  emitMessageUpdate(matchId, messageId, updateType, data) {
    this.io.to(`match:${matchId}`).emit('message_updated', {
      messageId,
      updateType, // 'edited', 'deleted', 'reaction_added', 'reaction_removed'
      data,
      timestamp: new Date(),
    });
  }

  // Emit new match notification
  async emitNewMatch(match, targetUserId = null) {
    if (targetUserId) {
      // Get target user's socket ID
      const targetSocketId = this.connectedUsers.get(targetUserId.toString());

      if (targetSocketId) {
        // Send to specific user with full match object using socket ID

        this.io.to(targetSocketId).emit('match_created', match);
      } else {


        // Send push notification for new match
        if (this.notificationService) {
          try {
            const { sendNewMatchNotification } = require('./sendNotification');
            const otherUserId = match.senderId.toString() === targetUserId.toString() ? match.receiverId : match.senderId;
            await sendNewMatchNotification(otherUserId, targetUserId);

          } catch (notificationError) {
            console.error('Error sending match push notification:', notificationError);
          }
        }
      }
    } else {

      console.error('Match data:', match);
    }
  }

  // Emit bot direct chat notification
  emitBotDirectChat(targetUserId, botUser, match) {
    this.io.to(`user:${targetUserId}`).emit('bot_direct_chat_created', {
      matchId: match._id,
      botUser: {
        id: botUser._id,
        name: botUser.name,
        profileImage: botUser.profileImage,
        age: botUser.age,
        location: botUser.location
      },
      match: {
        id: match._id,
        status: match.status,
        isMatched: match.isMatched,
        matchedAt: match.matchedAt,
        chatStartedAt: match.chatStartedAt,
        chatLifetime: match.chatLifetime
      },
      createdAt: new Date(),
      message: 'Yeni bir bot ile sohbet başlatıldı!'
    });


  }






  // Emit match status update
  async emitMatchStatusUpdate(matchId, status, updatedBy) {
    try {
      // Get match participants
      const match = await Match.findById(matchId);
      if (!match) return;

      const participants = [match.senderId.toString(), match.receiverId.toString()];

      // Send to each participant using their socket ID
      participants.forEach(userId => {
        const socketId = this.connectedUsers.get(userId);
        if (socketId) {
          this.io.to(socketId).emit('match_updated', {
            matchId,
            status,
            updatedBy,
            timestamp: new Date(),
          });

        }
      });
    } catch (error) {
      console.error('Error emitting match status update:', error);
    }
  }

  // Emit user blocked notification
  emitUserBlocked(blockedUserId, blockerData) {
    this.io.to(`user:${blockedUserId}`).emit('user_blocked', {
      blockerId: blockerData.blockerId,
      blockerName: blockerData.blockerName,
      timestamp: blockerData.timestamp,
      message: getLocalizedText('user_blocked_message', 'tr'), // Default to Turkish for now
    });
  }

  // Emit block success notification
  emitBlockSuccess(blockerId, blockedData) {
    this.io.to(`user:${blockerId}`).emit('user_block_success', {
      blockedUserId: blockedData.blockedUserId,
      blockedUserName: blockedData.blockedUserName,
      timestamp: blockedData.timestamp,
      message: 'Kullanıcı başarıyla engellendi',
    });
  }

  // Emit user unblocked notification
  emitUserUnblocked(unblockedUserId, unblockerData) {
    this.io.to(`user:${unblockedUserId}`).emit('user_unblocked', {
      unblockerId: unblockerData.unblockerId,
      unblockerName: unblockerData.unblockerName,
      timestamp: unblockerData.timestamp,
      message: 'Bu kullanıcı engelini kaldırdı',
    });
  }

  // Emit unblock success notification
  emitUnblockSuccess(unblockerId, unblockedData) {
    this.io.to(`user:${unblockerId}`).emit('user_unblock_success', {
      unblockedUserId: unblockedData.unblockedUserId,
      unblockedUserName: unblockedData.unblockedUserName,
      timestamp: unblockedData.timestamp,
      message: 'Kullanıcının engeli başarıyla kaldırıldı',
    });
  }

  // Get online users count
  getOnlineUsersCount() {
    return this.connectedUsers.size;
  }

  // Check if user is online
  isUserOnline(userId) {
    return this.connectedUsers.has(userId.toString());
  }

  // Get user's socket
  getUserSocket(userId) {
    const socketId = this.connectedUsers.get(userId.toString());
    return socketId ? this.io.sockets.sockets.get(socketId) : null;
  }

  // Send direct message to user
  sendToUser(userId, event, data) {
    // Get user's socket ID from connected users
    const socketId = this.connectedUsers.get(userId.toString());

    if (socketId) {
      this.io.to(socketId).emit(event, data);

    } else {

    }
  }

  // Send message to match room
  sendToMatch(matchId, event, data) {
    this.io.to(`match:${matchId}`).emit(event, data);
  }

  // Broadcast to all connected users
  broadcast(event, data) {
    this.io.emit(event, data);
  }

  // Broadcast to specific users
  broadcastToUsers(userIds, event, data) {
    userIds.forEach(userId => {
      this.sendToUser(userId, event, data);
    });
  }
}

module.exports = SocketManager;
