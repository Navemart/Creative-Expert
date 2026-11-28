import { createClient } from '@supabase/supabase-js';
import dotenv from 'dotenv';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const __dirname = dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: join(__dirname, '../../.env') });

const supabase = createClient(
  process.env.VITE_SUPABASE_URL,
  process.env.SUPABASE_SERVICE_KEY || process.env.VITE_SUPABASE_ANON_KEY
);

const BASE = 'https://www.skool.com/creative-expert-20-4282/classroom/';

// strip query params from embed URL — keep clean embed URL
function cleanLoom(url) {
  if (!url) return null;
  return url.split('?')[0];
}

const DATA = [
  { md: '3011d56e9991485d918843a48d895992', mod: '7ef3c007', loom_url: 'https://www.loom.com/embed/6dcf1c8dc3c24a259ea95059c7011673' },
  { md: '1531ae540e7e470689342688daa2f512', mod: '7ef3c007', loom_url: 'https://www.loom.com/embed/2e7478d04abb4a71aa0e3c322f13c2f9' },
  { md: 'f3c78731d4824ce7926ccf78b0d43695', mod: '7ef3c007', loom_url: 'https://www.loom.com/embed/357f9d53c9704b179faa9992412572c8' },
  { md: '996af0b37eb543f8a33ab661f8bb3179', mod: '7ef3c007', loom_url: 'https://www.loom.com/embed/4429817dcccd46dbb8a667ddb175ec8e' },
  { md: '25c061f190cc4ec196fedc0bdc5c502a', mod: '7ef3c007', loom_url: 'https://www.loom.com/embed/496a988da9f94e2981c96f4dfd913489' },
  { md: '863b69047a3a4654955ffa77676f1e6a', mod: '7ef3c007', loom_url: 'https://www.loom.com/embed/3e741ad41b314b3fbcb8479681a9b3bf' },
  { md: '0d3c7fd8866149e5828334d3e9bab3a4', mod: '7ef3c007', loom_url: 'https://www.loom.com/embed/4179ff3f26ee4ed9a7c05fa6b25168e5' },
  { md: '7e73319b908948899b6c5483b3535585', mod: '7ef3c007', loom_url: 'https://www.loom.com/embed/911e83de76e24e2d8bba23b26645abef' },
  { md: '7223d0a35e0043a68c37dec97557f5d0', mod: '7ef3c007', loom_url: 'https://www.loom.com/embed/78b1f93dda374d78b44d33704abd7b71' },
  { md: '94521d0f447d4a2ea130b31357cc99c8', mod: '7ef3c007', loom_url: 'https://www.loom.com/embed/52ee4b99d6ac4fd4ac0663aacb66cf5e' },
  { md: '94dccd0126934d8790cdcc17a8930aba', mod: '7ef3c007', loom_url: 'https://www.loom.com/embed/186875148063454da4cf71f7e5ae18e3' },
  { md: 'a31daa10c68745adad2b6a6fac757f03', mod: '7ef3c007', loom_url: 'https://www.loom.com/embed/326d636e26f84683aac507929de41f41' },
  { md: '6adca1b502214a15a194d31abc83ddf0', mod: '7ef3c007', loom_url: 'https://www.loom.com/embed/d24776bc432e4575893ba2d200655143' },
  { md: 'f6602f0bdcb7460283189c4ee7c58019', mod: '71a29e47', loom_url: 'https://www.loom.com/embed/42a1bc98f9b74c698008e68ef7e76012' },
  { md: '7e52a5b6ba0c4a3299eea7e19de2332a', mod: '71a29e47', loom_url: 'https://www.loom.com/embed/7534c5e77a764250a5acc310edd5b69f' },
  { md: '3a0cddba96ea4cf0baedd164eadd04b1', mod: '71a29e47', loom_url: 'https://www.loom.com/embed/6576ce9eefdd4d288b6702c46cc1e8c8' },
  { md: '31d70625909e444b93e498e03deec301', mod: '71a29e47', loom_url: 'https://www.loom.com/embed/dd3988c70bad44f18a2c093124bb39d3' },
  { md: '0fe93c5a96d64fc4a94e0fcb0f7a6047', mod: '71a29e47', loom_url: 'https://www.loom.com/embed/ac4722780d7048e39e0b75a9ec9b3134' },
  { md: 'c22d29a1a57246e5bc73781bbd4109bc', mod: '71a29e47', loom_url: 'https://www.loom.com/embed/ea08e946b1f24a99b0c66b68be1d40e1' },
  { md: '055e0c8a6220480cb9279ed66756b7ba', mod: '71a29e47', loom_url: 'https://www.loom.com/embed/7f14a1f9489b43d98fa022ed668765dd' },
  { md: '6771e60c6d1e40e1911138814f9b9b5c', mod: '71a29e47', loom_url: 'https://www.loom.com/embed/f8368bd416a34f9ea6fda779c945b7db' },
  { md: 'cb77ab4586bf48ce978434611bb8a6e9', mod: 'c0983e8c', loom_url: 'https://www.loom.com/embed/01f573b7097e45cdbc0e1e2fe254ec87' },
  { md: 'c4387fe7cb8d4bcfb6badd3a01f6bfb3', mod: 'c0983e8c', loom_url: 'https://www.loom.com/embed/7e27b4c8b25c484db1c1a12ae4a37891' },
  { md: 'ad8be4514b8840d981467872e71bccd9', mod: 'c0983e8c', loom_url: 'https://www.loom.com/embed/a2d68721822846ad8af588559f2afb4f' },
  { md: 'cb19ba108f4347f9ba95615807e860ec', mod: 'c0983e8c', loom_url: 'https://www.loom.com/embed/2911548e25414ad5ad80aecee2a0f409' },
  { md: '4a08f22fea104e8e89b8f25111a1129b', mod: 'c0983e8c', loom_url: 'https://www.loom.com/embed/5b3b4507ea654a2dbf8914f99cef7fd7' },
  { md: '26a99e0052bd4774be7b08cb9a1be25c', mod: 'c0983e8c', loom_url: 'https://www.loom.com/embed/3e0c74e4884e405a9d8a960dc1fef091' },
  { md: 'db44f1f6a7d144b0b1b542128e44e960', mod: 'c0983e8c', loom_url: 'https://www.loom.com/embed/a31907dd108d448e8bb4f9092b0fe176' },
  { md: '4bc8fac6b8f448cf8d25129763a699b0', mod: 'bc7b44a7', loom_url: 'https://www.loom.com/embed/d0998a6d76a5414ea0efea69203ad085' },
  { md: '1b1d102a45ac44b7b5bb3cc46fb6ff30', mod: 'bc7b44a7', loom_url: 'https://www.loom.com/embed/9638bc15360f44dba861a355b1ae8da1' },
  { md: '6d9c1f017a0140bca179adc8c8c5256e', mod: 'bc7b44a7', loom_url: 'https://www.loom.com/embed/ff8ff9aee9c44a29ae4e98049db03819' },
  { md: 'ed25807843b04762aa891c4907b10620', mod: 'bc7b44a7', loom_url: 'https://www.loom.com/embed/234449a2c8ee46f89724678bbbff8c0d' },
  { md: '4dbdb13176e34cc1b22a05e20331f526', mod: 'bc7b44a7', loom_url: 'https://www.loom.com/embed/c65986c8002b410f843b7e2e52132197' },
  { md: '6e2bc8fc5d3a49ee97a6ef400370dff8', mod: 'bc7b44a7', loom_url: 'https://www.loom.com/embed/adb71461d6a94ac3a43336ec056b05fa' },
  { md: 'a8588d0dacf74354aa4af998ab278dd0', mod: 'bc7b44a7', loom_url: 'https://www.loom.com/embed/22048972b81f43fcb0a4e0486999eabc' },
  { md: 'd4502a06000142a7991400c12b6f24d5', mod: 'bc7b44a7', loom_url: 'https://www.loom.com/embed/b92c5091d4d041c8a55ffe4387adbb48' },
  { md: '6cabc4031dfa4744b7c09c5a565e5e67', mod: 'bc7b44a7', loom_url: 'https://www.loom.com/embed/71edcac317f2499fbc828bcf7082e94c' },
  { md: '783c4ebf67254f3ea9e2744da59dd210', mod: 'bc7b44a7', loom_url: 'https://www.loom.com/embed/b82a5a454d684dd18978c31541222fbb' },
  { md: '51d370cf3f5d4f54b221eceb706703a8', mod: 'bc7b44a7', loom_url: 'https://www.loom.com/embed/c8f53724cef340fda437d9dfe5eb0527' },
  { md: '28a083d3704e4fdea1aa1fe7718dcb9e', mod: 'bc7b44a7', loom_url: 'https://www.loom.com/embed/e6ec9ebcdfe1451b98b457e65dad0cb9' },
  { md: 'daac6ceff3524549a0c1be34b866ff06', mod: '4e72083b', loom_url: 'https://www.loom.com/embed/314e7ee48a534a6ea947b361e23d843d' },
  { md: '5108640462cb47c8b80d3add0598164f', mod: '4e72083b', loom_url: 'https://www.loom.com/embed/ffbdd4cf32e44d85bb997629c3809013' },
  { md: '15689b83036341f092a767b6612d4a41', mod: '9a477801', loom_url: 'https://www.loom.com/embed/7a2e2056370f449998d2754ec29e59f9' },
  { md: 'e938a2b2ae8d4fe597af222d8ace1dc3', mod: '9a477801', loom_url: 'https://www.loom.com/embed/99ec5e52792d4e24bf21678ee05e917b' },
  { md: '68388119e9e44ef8bf201ae1bc565bfc', mod: '9a477801', loom_url: 'https://www.loom.com/embed/7acddbb65d5b4d509f29455caaf92aed' },
  { md: 'a481349975334c1e9a139b3dd9f45ee2', mod: '9a477801', loom_url: 'https://www.loom.com/embed/a42e2c034dbb40f3ad21a22530a75e9c' },
  { md: '3c823109240440bda878e8538ff7d1e2', mod: '9a477801', loom_url: 'https://www.loom.com/embed/3c3a7dbcb7b34cc19531c93a24ec34d4' },
  { md: 'ae01cbeb06ec4f9b8194182c64fc0d8b', mod: '9a477801', loom_url: 'https://www.loom.com/embed/795ecee5d3f64ce4877c645f0a948963' },
  { md: 'b3f57316f9474046a4a793de54bb33d0', mod: '9a477801', loom_url: 'https://www.loom.com/embed/f4b75055fb224036907eb6d6a9189f81' },
  { md: 'f40216dc8c2b4630b60239a91807ea95', mod: '9a477801', loom_url: 'https://www.loom.com/embed/0030da92d8cb457faa8dfce9699b9e05' },
  { md: '03a1f1764f0940c29cda7029a17f52fa', mod: '9a477801', loom_url: 'https://www.loom.com/embed/808f33978fc749dd8a5aee70747f1a66' },
  { md: '0d22a15117564e8891e44b6e08dddf11', mod: '9a477801', loom_url: 'https://www.loom.com/embed/fe4f3208c1c344829f8c47b0e252b801' },
  { md: 'f4ce67a9ca5f4e858502469b50c33689', mod: '9a477801', loom_url: 'https://www.loom.com/embed/cde1e5921caf4b048f2236615632ef71' },
  { md: '97e5b9de20c9459a9e151241ff5b607e', mod: 'afaa275a', loom_url: 'https://www.loom.com/embed/8ad40a4cdea648e785f3d7dd7a521b00' },
];

async function run() {
  console.log(`🚀 מעדכן ${DATA.length} שיעורים עם Loom URLs...`);
  let updated = 0;
  let errors = 0;

  for (const { md, mod, loom_url } of DATA) {
    const skool_url = `${BASE}${mod}?md=${md}`;
    const { error } = await supabase
      .from('training_lessons')
      .update({ loom_url })
      .eq('skool_url', skool_url);

    if (error) {
      console.error(`❌ ${md}:`, error.message);
      errors++;
    } else {
      updated++;
    }
  }

  console.log(`\n✅ עודכנו ${updated} שיעורים`);
  if (errors) console.log(`❌ שגיאות: ${errors}`);
}

run().catch(console.error);
