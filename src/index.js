import express from 'express';
import cookieParser from 'cookie-parser';
import multer from 'multer';
import path from 'path';
import fs from 'fs';
import {
  Client, GatewayIntentBits, Partials, ChannelType, PermissionFlagsBits,
  EmbedBuilder, ActionRowBuilder, StringSelectMenuBuilder, ButtonBuilder,
  ButtonStyle, Events, REST, Routes, SlashCommandBuilder, AttachmentBuilder,
  ModalBuilder, TextInputBuilder, TextInputStyle
} from 'discord.js';
import { getSetting, setSetting, getSettingsObject, getSections, getSection, addSection, updateSection, deleteSection, getBadWords, addBadWords, deleteBadWord, updateBadWord, nextTicketId, addTicket, findOpenTicketByChannel, closeTicket, setTicketBusy, latestTickets } from './db.js';
import { ENV } from './env.js';

if (!ENV.token || !ENV.clientId || !ENV.guildId) console.log('⚠️ evn - هـنـاك خـطـاء بـرمـجـي داخـل مـلـف');
fs.mkdirSync('./public/uploads', { recursive: true });
const storage = multer.diskStorage({ destination:'./public/uploads', filename:(req,file,cb)=>{ const ext=path.extname(file.originalname||'').toLowerCase()||'.png'; cb(null, Date.now()+'-'+Math.random().toString(16).slice(2)+ext); }});
const upload = multer({ storage });
const client = new Client({ intents:[GatewayIntentBits.Guilds,GatewayIntentBits.GuildMembers,GatewayIntentBits.GuildMessages,GatewayIntentBits.MessageContent], partials:[Partials.Channel] });

const commands = [ new SlashCommandBuilder().setName('setup-tickets').setDescription('إرسـال لـوحـة الـتـذاكـر').addChannelOption(o=>o.setName('channel').setDescription('الـروم').setRequired(true)) ].map(c=>c.toJSON());
new REST({version:'10'}).setToken(ENV.token).put(Routes.applicationGuildCommands(ENV.clientId, ENV.guildId), {body:commands}).catch(console.error);

const safe = v => String(v ?? '').trim();
function badWords(){ return getBadWords(); }
function supportRoleIds(sec){ try { return JSON.parse(sec?.support_roles || '[]').filter(Boolean).map(String); } catch { return []; } }
function roleOverwrites(sec){ return supportRoleIds(sec).map(id=>({ id, allow:[PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.AttachFiles] })); }
function isStaff(member, sec){ return member.permissions.has(PermissionFlagsBits.Administrator) || supportRoleIds(sec).some(r=>member.roles.cache.has(r)); }
function localFileFromPublic(value){ if(!value || !String(value).startsWith('/public/uploads/')) return null; const filePath=path.join(process.cwd(), String(value).replace(/^\//,'')); return fs.existsSync(filePath)?filePath:null; }
function imageAttachment(value, name){ const filePath=localFileFromPublic(value); if(!filePath) return null; const ext=path.extname(filePath)||'.png'; return { file:new AttachmentBuilder(filePath,{name:`${name}${ext}`}), url:`attachment://${name}${ext}` }; }
function parseDiscordEmoji(value){ const v=safe(value); if(!v) return null; const custom=v.match(/^<(a?):([A-Za-z0-9_~]+):(\d{17,25})>$/); if(custom) return {name:custom[2], id:custom[3], animated:custom[1]==='a'}; const idOnly=v.match(/^(\d{17,25})$/); if(idOnly) return {name:'emoji', id:idOnly[1]}; return v; }
function makeTicketSelect(list){
  const opts=list.slice(0,25).map(s=>{ const o={ label:safe(s.name).slice(0,100)||'فـتـح تـذكـرة', value:String(s.id) }; const e=parseDiscordEmoji(s.option_emoji); if(e) o.emoji=e; return o; });
  if(!opts.length) opts.push({label:'لا تـوجـد فـئـات مـتـاحـة', value:'none'});
  return [new ActionRowBuilder().addComponents(new StringSelectMenuBuilder().setCustomId('mk5_ticket_select').setPlaceholder('اخـتـر نـوع الـتـذكـرة').addOptions(opts))];
}
function ticketPanel(){ const panel=imageAttachment(getSetting('panel_image'), 'mk5-ticket-panel'); const payload={components:makeTicketSelect(getSections({enabledOnly:true}))}; if(panel) payload.files=[panel.file]; return payload; }
function ticketButtons(){ return [new ActionRowBuilder().addComponents(
  new ButtonBuilder().setCustomId('mk5_staff_options').setLabel('خـيـارات الـمـسـؤول').setStyle(ButtonStyle.Primary).setEmoji('🛠️'),
  new ButtonBuilder().setCustomId('mk5_member_options').setLabel('خـيـارات الـعـضـو').setStyle(ButtonStyle.Secondary).setEmoji('👤')
)]; }
function staffMenu(){ return [new ActionRowBuilder().addComponents(new StringSelectMenuBuilder().setCustomId('mk5_staff_menu').setPlaceholder('اخـتـر إجـراء الـمـسـؤول').addOptions([
  {label:'إغـلاق هـذه الـتـذكـرة وحـذفـهـا', value:'close_delete', emoji:'🔒'},
  {label:'تـذكـيـر الـعـضـو عـبـر الـخـاص', value:'remind_member', emoji:'📩'}
]))]; }
function memberMenu(){ return [new ActionRowBuilder().addComponents(new StringSelectMenuBuilder().setCustomId('mk5_member_menu').setPlaceholder('اخـتـر إجـراء الـعـضـو').addOptions([
  {label:'تـذكـيـر الـمـسـؤولـيـن', value:'remind_staff', emoji:'📣'},
  {label:'انـشـغـال لـفـتـرة مـعـيـنـة', value:'busy', emoji:'⏳'}
]))]; }
function busyLeft(t){ if(!t?.busy_until) return ''; const now=Math.floor(Date.now()/1000); if(Number(t.busy_until)<=now) return ''; const mins=Math.ceil((Number(t.busy_until)-now)/60); const h=Math.floor(mins/60), m=mins%60; return h ? `${h} ساعة و ${m} دقيقة` : `${m} دقيقة`; }

async function openTicket(i, sec){
  const n=nextTicketId();
  const chName=`${sec.channel_emoji || '🎫'}〡𝐓𝐢𝐜𝐤𝐞𝐭－${n}`.replace(/\s+/g,'-').slice(0,95);
  const guild=i.guild;
  const ch=await guild.channels.create({ name:chName, type:ChannelType.GuildText, parent:safe(sec.category_id)||undefined, permissionOverwrites:[
    {id:guild.roles.everyone.id, deny:[PermissionFlagsBits.ViewChannel]},
    {id:i.user.id, allow:[PermissionFlagsBits.ViewChannel,PermissionFlagsBits.SendMessages,PermissionFlagsBits.ReadMessageHistory,PermissionFlagsBits.AttachFiles]},
    ...roleOverwrites(sec)
  ]});
  addTicket({id:n, section_id:sec.id, user_id:i.user.id, channel_id:ch.id, status:'open'});
  const embed=new EmbedBuilder().setColor(0x2f3440).setDescription(safe(sec.auto_reply)||`مـرحـبـاً اخ ${i.user}، ادخـل هـنـا طـلـبـك وسـيـتـم الـرد عـلـيـك قـريـبـاً`).setFooter({text:`Ticket #${n}`});
  await ch.send({content:`${i.user}`, embeds:[embed], components:ticketButtons()});
  return i.reply({content:`تـم انـشـاء تـذكـرتـك بـنـجـاح : ${ch}`, ephemeral:true});
}

process.on('unhandledRejection', err=>console.log('⚠️ Promise Error:', err?.message||err));
process.on('uncaughtException', err=>console.log('⚠️ System Error:', err?.message||err));
client.once(Events.ClientReady,()=>console.log(`✅ Bot Ready: ${client.user.tag}`));
client.on(Events.GuildMemberAdd, async m=>{ if(ENV.autoRoleId) await m.roles.add(ENV.autoRoleId).catch(()=>{}); });
client.on(Events.MessageCreate, async msg=>{ if(!msg.guild || msg.author.bot) return; const found=badWords().find(w=>msg.content.toLowerCase().includes(w.toLowerCase())); if(found){ await msg.delete().catch(()=>{}); await msg.channel.send({content:`تـم رصـد كـلـمـة او رابـط مـحـظـور، يـرجـى الانـتـبـاه لـمـا تـقـوم | ${msg.author}`, allowedMentions:{users:[msg.author.id]}}).then(m=>setTimeout(()=>m.delete().catch(()=>{}),4000)).catch(()=>{}); }});
client.on(Events.InteractionCreate, async i=>{
  try {
    if(i.isChatInputCommand() && i.commandName==='setup-tickets'){
      if(!i.memberPermissions.has(PermissionFlagsBits.Administrator)) return i.reply({content:'لايـوجـد لـديـك صـلاحـيـة لـهـذا الأمـر', ephemeral:true});
      const ch=i.options.getChannel('channel'); await ch.send(ticketPanel()); return i.reply({content:'تـم إرسـال لـوحـة الـتـذاكـر بـنـجـاح', ephemeral:true});
    }
    if(i.isStringSelectMenu() && i.customId==='mk5_ticket_select'){
      const id=i.values?.[0]; if(!id || id==='none') return i.reply({content:'لا تـوجـد فـئـات تـذاكـر مـتـاحـة حـالـيـاً', ephemeral:true});
      const sec=getSection(id); if(!sec) return i.reply({content:'الـقـسـم غـيـر مـوجـود', ephemeral:true});
      return openTicket(i, sec);
    }
    if(i.isButton() && (i.customId==='mk5_staff_options' || i.customId==='mk5_member_options')){
      const t=findOpenTicketByChannel(i.channelId); if(!t) return i.reply({content:'هـذه لـيـسـت تـذكـرة مـفـتـوحـة', ephemeral:true});
      const sec=getSection(t.section_id);
      if(i.customId==='mk5_staff_options'){
        if(!isStaff(i.member, sec)) return i.reply({content:'هـذا الـخـيـار لـلـمـسـؤولـيـن الـمـحـدديـن فـقـط', ephemeral:true});
        return i.reply({content:'تـم انـشـاء قـائـمـة الـمـسـؤول', components:staffMenu(), ephemeral:true});
      }
      if(String(i.user.id)!==String(t.user_id)) return i.reply({content:'هـذا الـخـيـار لـلـمـسـؤولـيـن الـمـحـدديـن فـقـط', ephemeral:true});
      return i.reply({content:'تـم انـشـاء قـائـمـة الـعـضـو', components:memberMenu(), ephemeral:true});
    }
    if(i.isStringSelectMenu() && i.customId==='mk5_staff_menu'){
      const t=findOpenTicketByChannel(i.channelId); if(!t) return i.reply({content:'هـذه لـيـسـت تـذكـرة مـفـتـوحـة', ephemeral:true});
      const sec=getSection(t.section_id); if(!isStaff(i.member, sec)) return i.reply({content:'هـذا الـخـيـار لـلـمـسـؤولـيـن الـمـحـدديـن فـقـط', ephemeral:true});
      const action=i.values?.[0];
      if(action==='close_delete') { closeTicket(t.id); await i.reply('سـيـتـم حـذف الـتـذـكـرة خـلال 5 ثـوانـي'); return setTimeout(()=>i.channel.delete().catch(()=>{}),5000); }
      if(action==='remind_member'){
        const left=busyLeft(t); if(left) return i.reply({content:`الـعـضـو مـحـدد حـالـة انـشـغـال حـالـيـاً، الـمـتـبـقـي : ${left}`, ephemeral:true});
        const user=await client.users.fetch(t.user_id).catch(()=>null);
        if(user) await user.send(`فـضـلا اخ ${user} يـرجـى مـنـك مـراجـعـة تـذكـرتـك رقـم #${t.id} قـبـل اغـلاقـهـا مـن قـبـل فـريـق مـتـجـر ${i.guild.name}`).catch(()=>{});
        return i.reply({content:'تـم إرسـال تـذكـيـر لـلـعـضـو عـبـر الـخـاص بـنـجـاح', ephemeral:true});
      }
    }
    if(i.isStringSelectMenu() && i.customId==='mk5_member_menu'){
      const t=findOpenTicketByChannel(i.channelId); if(!t) return i.reply({content:'هـذه لـيـسـت تـذكـرة مـفـتـوحـة', ephemeral:true});
      if(String(i.user.id)!==String(t.user_id)) return i.reply({content:'هـذا الـخـيـار لـصـاحـب الـتـذكـرة فـقـط', ephemeral:true});
      const action=i.values?.[0];
      if(action==='remind_staff'){
        const sec=getSection(t.section_id); const mentions=supportRoleIds(sec).map(id=>`<@&${id}>`).join(' ');
        await i.channel.send({content:`تـذكـيـر مـن صـاحـب الـتـذكـرة ${i.user} الـى ${mentions || '@here'} بـخـصـوص الـتـذكـرة #${t.id}`, allowedMentions:{roles:supportRoleIds(sec), users:[i.user.id]}}).catch(()=>{});
        return i.reply({content:'تـم تـذكـيـر الـمـسـؤولـيـن داخـل الـتـذكـرة', ephemeral:true});
      }
      if(action==='busy'){
        const modal=new ModalBuilder().setCustomId('mk5_busy_modal').setTitle('تـحـديـد مـدة الانـشـغـال');
        const hours=new TextInputBuilder().setCustomId('hours').setLabel('عـدد الـسـاعـات').setStyle(TextInputStyle.Short).setPlaceholder('مثال: 2').setRequired(true).setMaxLength(3);
        modal.addComponents(new ActionRowBuilder().addComponents(hours));
        return i.showModal(modal);
      }
    }
    if(i.isModalSubmit() && i.customId==='mk5_busy_modal'){
      const t=findOpenTicketByChannel(i.channelId); if(!t || String(i.user.id)!==String(t.user_id)) return i.reply({content:'هذا الخيار لصاحب التذكرة فقط', ephemeral:true});
      const hours=Math.min(72, Math.max(1, Number(i.fields.getTextInputValue('hours').replace(/[^0-9]/g,'')||1)));
      setTicketBusy(t.id, hours);
      await i.channel.send(`الاخ ${i.user} فـي حـالـة انـشـغـال لـمـدة ${hours} سـاعـة يـرجـى عـدم إغـلاق الـتـذكـرة خـلال هـذه الـفـتـرة`).catch(()=>{});
      return i.reply({content:`تـم حـفـظ حـالـة الانـشـغـال لـمـدة ${hours} سـاعـة`, ephemeral:true});
    }
  } catch(err) { console.log('⚠️ Interaction Error:', err?.message || err); if(!i.replied && !i.deferred) i.reply({content:'هـنـاك خـطـأ داخـلـي، يـرجـى الـتـاكـد مـن الـسـي ام دي', ephemeral:true}).catch(()=>{}); }
});

const app=express(); app.set('view engine','ejs'); app.set('views','./src/views'); app.use(express.urlencoded({extended:true})); app.use(cookieParser()); app.use('/public', express.static('./public'));
function auth(req,res,next){ if(req.cookies.mk5auth==='ok') return next(); res.redirect('/login'); }
app.get('/login',(req,res)=>res.render('login'));
app.post('/login',(req,res)=>{ if(req.body.user===ENV.webUser && req.body.pass===ENV.webPass){ res.cookie('mk5auth','ok',{httpOnly:true}); return res.redirect('/'); } res.redirect('/login'); });
app.get('/logout',(req,res)=>{res.clearCookie('mk5auth');res.redirect('/login')});
app.get('/', auth, (req,res)=>res.render('index',{sections:getSections(), settings:getSettingsObject(), words:badWords(), tickets:latestTickets(20)}));
app.post('/settings', auth, upload.single('panel_upload'), (req,res)=>{ if(req.file) setSetting('panel_image','/public/uploads/'+req.file.filename); res.redirect('/'); });
function rolesCsv(v){ return JSON.stringify(String(v||'').split(',').map(x=>x.trim()).filter(Boolean)); }
app.post('/section', auth, upload.single('image_upload'), (req,res)=>{ const img=req.file?'/public/uploads/'+req.file.filename:''; addSection({ name:req.body.name, description:req.body.description, category_id:req.body.category_id, support_roles:rolesCsv(req.body.support_roles), option_emoji:req.body.option_emoji, channel_emoji:req.body.channel_emoji, image_url:img, auto_reply:req.body.auto_reply, enabled:req.body.enabled?1:0, sort_order:Number(req.body.sort_order||0) }); res.redirect('/#sections'); });
app.post('/section/:id/update', auth, upload.single('image_upload'), (req,res)=>{ const old=getSection(req.params.id); const img=req.file?'/public/uploads/'+req.file.filename:(old?.image_url||''); updateSection(req.params.id, { name:req.body.name, description:req.body.description, category_id:req.body.category_id, support_roles:rolesCsv(req.body.support_roles), option_emoji:req.body.option_emoji, channel_emoji:req.body.channel_emoji, image_url:img, auto_reply:req.body.auto_reply, enabled:req.body.enabled?1:0, sort_order:Number(req.body.sort_order||0) }); res.redirect('/#sections'); });
app.post('/section/:id/delete', auth, (req,res)=>{ deleteSection(req.params.id); res.redirect('/#sections'); });
app.post('/words', auth, (req,res)=>{ addBadWords((req.body.words||'').split('\n').map(x=>x.trim()).filter(Boolean)); res.redirect('/#protection'); });
app.post('/words/delete', auth, (req,res)=>{ deleteBadWord(req.body.word); res.redirect('/#protection'); });
app.post('/words/update', auth, (req,res)=>{ updateBadWord(req.body.old_word, req.body.new_word); res.redirect('/#protection'); });
app.listen(ENV.port,()=>console.log(`🌐 Dashboard : http://localhost:${ENV.port}`));
client.login(ENV.token);
