
require('dotenv').config();
const facebookService = require('../src/services/facebookService');

async function main() {
    // The referrer string provided by the user
    const referrer = 'utm_source=apps.facebook.com&utm_campaign=fb4a&utm_content=%7B%22app%22%3A820215047632511%2C%22t%22%3A1765754104%2C%22source%22%3A%7B%22data%22%3A%225fff9d0f2aaa2a59ca7948bb64e7c2f99c2b10474136aed3f769ae3b84616c866fb269b8342d11b59655699a5ed3b8d1570b2f1680ef5fa40f212c96a31b717492d7839289f4586913e0b591a7e8a4c61d393db55884593308fc0d981b55d8e5dc1d2682af44d257b686f037ff6a413837532442ec9825ca162008c2bccf390f7cb885c9e6f6df7130526959b436a6036eedc1332db6fd7ff5f57a2ac47721cd0509dc22d59d3b0f5415f97f0edd22d0fc2a1735c8c8842dff12632b7bdd87ea58ad409da49e0a029a289dde793686044ed01bb836a1a13c3df0e24b6e12016b0d03891050cf64df2ecff047fb1982ab52569237c4fb3815cbad9f3c43477cafa0bf4ae1a4093b12d1c5c0ab80591e90e71ca275ea33dc34af7933cd41c7f9c4f6d2f69b7e07a91c924ba840af660a146843b1ed6c9d76c8aa875781405ff52d24e3a57f62e43f81e223b860c1e839c3763377349c2e8d7c80abab34053309e5559ccf0031da2a863a7edf88da3789467c75da5a11ba113e98d10e5ac0818600c441ff03e95b5d0b9a93a6a7283d84516921882a32e661a159e0e285833595cb8ced775a2ec374d5de0a7620544013e8880a4036d2e3d79a0bc6add0008381bf7cfe8e89d72af55ad137d370edfe506a50d490a09589f99d478f4739710a103220%22%2C%22nonce%22%3A%22417ec4521c9a7d20a4fee7d0%22%7D%7D';

    console.log('Testing referrer processing...');
    console.log('Using Key:', process.env.FACEBOOK_INSTALL_REFERRER_DECRYPTION_KEY);
    
    const result = await facebookService.processInstallReferrer(referrer);
    
    console.log('Result:', JSON.stringify(result, null, 2));

    if (result.success && result.decrypted) {
        if (result.decrypted.source && result.decrypted.source.data) {
             console.log('WARNING: STILL ENCRYPTED DATA DETECTED IN NESTED OBJECT!');
        } else {
             console.log('SUCCESS: Data fully decrypted.');
             const campaignId = result.decrypted.campaign_group_id || result.decrypted.campaign_id;
             console.log('Extracted Campaign ID:', campaignId);
        }
    } else {
        console.log('FAILURE: Decryption failed.');
    }
}

main();
