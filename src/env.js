import fs from 'fs';
if (fs.existsSync('.env')) {
  for (const line of fs.readFileSync('.env','utf8').split(/\r?\n/)) {
    const m = line.match(/^([^#=]+)=(.*)$/); if (m) process.env[m[1].trim()] = m[2].trim();
  }
}
export const ENV = {
  token: process.env.DISCORD_TOKEN,
  clientId: process.env.CLIENT_ID,
  guildId: process.env.GUILD_ID,
  port: Number(process.env.WEB_PORT || 3000),
  webUser: process.env.WEB_USER || 'admin',
  webPass: process.env.WEB_PASS || 'mk5admin',
  logChannelId: process.env.LOG_CHANNEL_ID || '',
  autoRoleId: process.env.AUTO_ROLE_ID || ''
};
