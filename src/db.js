import fs from 'fs';
import path from 'path';

const DATA_DIR = './data';
const DATA_FILE = path.join(DATA_DIR, 'mk5_tickets.json');
fs.mkdirSync(DATA_DIR, { recursive: true });

const DEFAULT_DATA = { settings: {}, sections: [], tickets: [], blacklist_words: [] };

function clone(v){ return JSON.parse(JSON.stringify(v)); }
function readData() {
  try {
    if (!fs.existsSync(DATA_FILE)) { fs.writeFileSync(DATA_FILE, JSON.stringify(DEFAULT_DATA, null, 2)); return clone(DEFAULT_DATA); }
    const parsed = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
    return {
      settings: parsed.settings || {},
      sections: Array.isArray(parsed.sections) ? parsed.sections : [],
      tickets: Array.isArray(parsed.tickets) ? parsed.tickets : [],
      blacklist_words: Array.isArray(parsed.blacklist_words) ? parsed.blacklist_words : []
    };
  } catch { return clone(DEFAULT_DATA); }
}
let data = readData();
function saveData(){ fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2)); }
function nextId(list){ return (list.reduce((m, x)=>Math.max(m, Number(x.id||0)), 0)||0)+1; }
function clean(v, fallback=''){ const s=String(v??'').trim(); return s || fallback; }

function getSetting(key, def=''){ return data.settings[key] ?? def; }
function setSetting(key, value){ data.settings[key] = String(value ?? ''); saveData(); }
function getSettingsObject(){ return { ...data.settings }; }

function getSections({ enabledOnly=false }={}){
  return data.sections.filter(s=>!enabledOnly || Number(s.enabled)===1).sort((a,b)=>Number(a.sort_order||0)-Number(b.sort_order||0)||Number(a.id)-Number(b.id));
}
function getSection(id){ return data.sections.find(s=>Number(s.id)===Number(id)); }
function sectionPayload(section, existing={}){
  return {
    ...existing,
    name: clean(section.name, existing.name || 'قسم تذاكر'),
    description: clean(section.description, existing.description || ''),
    category_id: clean(section.category_id, existing.category_id || ''),
    support_roles: section.support_roles || existing.support_roles || '[]',
    option_emoji: clean(section.option_emoji, existing.option_emoji || '🎫'),
    channel_emoji: clean(section.channel_emoji, existing.channel_emoji || '🎫'),
    image_url: section.image_url !== undefined ? section.image_url : (existing.image_url || ''),
    auto_reply: clean(section.auto_reply, existing.auto_reply || 'مرحباً، اكتب طلبك وسيتم الرد عليك قريباً.'),
    enabled: Number(section.enabled ?? existing.enabled ?? 1),
    sort_order: Number(section.sort_order ?? existing.sort_order ?? 0)
  };
}
function addSection(section){ const item = { id: nextId(data.sections), ...sectionPayload(section) }; data.sections.push(item); saveData(); return item; }
function updateSection(id, section){ const item = getSection(id); if(!item) return null; Object.assign(item, sectionPayload(section, item)); saveData(); return item; }
function deleteSection(id){ data.sections = data.sections.filter(s=>Number(s.id)!==Number(id)); saveData(); }

function getBadWords(){ return [...new Set(data.blacklist_words.map(String).filter(Boolean))]; }
function addBadWords(words){ const set=new Set(getBadWords()); for(const w of words) if(clean(w)) set.add(clean(w)); data.blacklist_words=[...set]; saveData(); }
function deleteBadWord(word){ data.blacklist_words = getBadWords().filter(w=>w!==word); saveData(); }
function updateBadWord(oldWord, newWord){ const set = new Set(getBadWords().filter(w=>w!==oldWord)); if(clean(newWord)) set.add(clean(newWord)); data.blacklist_words=[...set]; saveData(); }

function nextTicketId(){ return nextId(data.tickets); }
function addTicket(ticket){
  data.tickets.push({ id:Number(ticket.id||nextTicketId()), section_id:Number(ticket.section_id||0), user_id:String(ticket.user_id||''), channel_id:String(ticket.channel_id||''), status:ticket.status||'open', created_at:ticket.created_at||Math.floor(Date.now()/1000), closed_at:null, busy_until:null });
  saveData();
}
function findOpenTicketByChannel(channelId){ return data.tickets.find(t=>String(t.channel_id)===String(channelId) && t.status==='open'); }
function closeTicket(id){ const t=data.tickets.find(x=>Number(x.id)===Number(id)); if(t){ t.status='closed'; t.closed_at=Math.floor(Date.now()/1000); saveData(); } }
function setTicketBusy(id, hours){ const t=data.tickets.find(x=>Number(x.id)===Number(id)); if(t){ t.busy_until = Math.floor(Date.now()/1000) + Math.max(1, Number(hours||1))*3600; saveData(); return t; } return null; }
function latestTickets(limit=20){ return [...data.tickets].sort((a,b)=>Number(b.id)-Number(a.id)).slice(0,limit); }

export { getSetting,setSetting,getSettingsObject,getSections,getSection,addSection,updateSection,deleteSection,getBadWords,addBadWords,deleteBadWord,updateBadWord,nextTicketId,addTicket,findOpenTicketByChannel,closeTicket,setTicketBusy,latestTickets };
