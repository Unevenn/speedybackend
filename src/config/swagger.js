const swaggerJsdoc = require('swagger-jsdoc');
const swaggerUi = require('swagger-ui-express');

const options = {
  definition: {
    openapi: '3.0.0',
    info: {
      title: 'speedy Dating App API',
      version: '1.0.0',
      description: 'API documentation for speedy dating application',
      contact: {
        name: 'speedy Team',
        email: 'support@speedy.com',
      },
    },
    servers: [
      {
        url: 'https://speedylive.app',
        description: 'Development server',
      },
    ],
    components: {
      securitySchemes: {
        bearerAuth: {
          type: 'http',
          scheme: 'bearer',
          bearerFormat: 'JWT',
        },
      },
      schemas: {
        User: {
          type: 'object',
          properties: {
            _id: { type: 'string' },
            name: { type: 'string' },
            email: { type: 'string' },
            age: { type: 'number' },
            gender: { type: 'string', enum: ['male', 'female', 'other'] },
            profileImage: { type: 'string' },
            bio: { type: 'string' },
            interests: { type: 'array', items: { type: 'string' } },
            location: {
              type: 'object',
              properties: {
                type: { type: 'string', default: 'Point' },
                coordinates: { type: 'array', items: { type: 'number' } },
              },
            },
            isOnline: { type: 'boolean' },
            lastSeen: { type: 'string', format: 'date-time' },
          },
        },
        Match: {
          type: 'object',
          properties: {
            _id: { type: 'string' },
            senderId: { type: 'string' },
            receiverId: { type: 'string' },
            isMatched: { type: 'boolean' },
            matchedAt: { type: 'string', format: 'date-time' },
            status: { type: 'string', enum: ['pending', 'matched', 'expired', 'unmatched'] },
            chatLifetime: { type: 'number' },
            chatStartedAt: { type: 'string', format: 'date-time' },
            chatExpiresAt: { type: 'string', format: 'date-time' },
            distance: { type: 'number' },
            commonInterests: { type: 'array', items: { type: 'string' } },
          },
        },
        Message: {
          type: 'object',
          properties: {
            _id: { type: 'string' },
            matchId: { type: 'string' },
            senderId: { type: 'string' },
            receiverId: { type: 'string' },
            content: { type: 'string' },
            messageType: { 
              type: 'string', 
              enum: ['text', 'image', 'emoji', 'gif', 'voice', 'video', 'file', 'location'] 
            },
            isRead: { type: 'boolean' },
            readAt: { type: 'string', format: 'date-time' },
            createdAt: { type: 'string', format: 'date-time' },
            replyTo: { type: 'string' },
          },
        },
        ApiResponse: {
          type: 'object',
          properties: {
            success: { type: 'boolean' },
            message: { type: 'string' },
            data: { type: 'object' },
          },
        },
        Notification: {
          type: 'object',
          properties: {
            _id: { type: 'string' },
            userId: { type: 'string' },
            title: { type: 'string' },
            message: { type: 'string' },
            type: { 
              type: 'string', 
              enum: ['message', 'match', 'like', 'system', 'announcement', 'maintenance', 'promotion'] 
            },
            priority: { 
              type: 'string', 
              enum: ['low', 'normal', 'high', 'urgent'] 
            },
            isRead: { type: 'boolean', default: false },
            readAt: { type: 'string', format: 'date-time' },
            data: { type: 'object' },
            scheduledFor: { type: 'string', format: 'date-time' },
            metadata: { type: 'object' },
            createdAt: { type: 'string', format: 'date-time' },
            updatedAt: { type: 'string', format: 'date-time' },
          },
        },
        ErrorResponse: {
          type: 'object',
          properties: {
            success: { type: 'boolean', default: false },
            message: { type: 'string' },
            error: { type: 'string' },
          },
        },
      },
      responses: {
        UnauthorizedError: {
          description: 'Authentication token is missing or invalid',
          content: {
            'application/json': {
              schema: {
                $ref: '#/components/schemas/ErrorResponse'
              }
            }
          }
        },
        ServerError: {
          description: 'Internal server error',
          content: {
            'application/json': {
              schema: {
                $ref: '#/components/schemas/ErrorResponse'
              }
            }
          }
        }
      },
    },
    security: [
      {
        bearerAuth: [],
      },
    ],
  },
  apis: ['./src/routes/*.js', './src/routes/**/*.js'], // paths to files containing OpenAPI definitions
};

const specs = swaggerJsdoc(options);

module.exports = {
  specs,
  swaggerUi,
};