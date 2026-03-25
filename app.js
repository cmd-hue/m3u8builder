const $ = sel => document.querySelector(sel);
const entriesEl = $('#entries');
const filesEl = $('#files');
const addEntryBtn = $('#addEntry');
const generateBtn = $('#generate');
const clearBtn = $('#clear');
const formatSel = $('#format');
const playlistTitle = $('#playlistTitle');
const targetDuration = $('#targetDuration');

let entries = [];

function createEntry(data = {}) {
  const id = Math.random().toString(36).slice(2,9);
  const el = document.createElement('div');
  el.className = 'entry';
  el.dataset.id = id;
  el.innerHTML = `
    <div class="meta">
      <input class="url" placeholder="URL (or local path)" value="${escapeHtml(data.url||'')}" />
      <input class="title small" placeholder="Display title (optional)" value="${escapeHtml(data.title||'')}" />
      <div class="small">EXTINF extras (key="value",...)</div>
      <input class="attrs small" placeholder='eg: logo="cover.jpg"' value="${escapeHtml(data.attrs||'')}" />
    </div>
    <input class="duration" placeholder="Duration sec (-1 for live)" value="${escapeHtml(data.duration!=null?data.duration:'-1')}" />
    <input class="group small" placeholder="Group (EXTGRP)" value="${escapeHtml(data.group||'')}" />
    <button class="remove" title="Remove">✕</button>
  `;
  entriesEl.appendChild(el);

  const entryObj = {id, el};
  entries.push(entryObj);

  el.querySelector('.remove').addEventListener('click', () => {
    entries = entries.filter(e=>e.id!==id);
    el.remove();
  });

  return entryObj;
}

function escapeHtml(s){ return String(s).replaceAll('"','&quot;').replaceAll('<','&lt;').replaceAll('>','&gt;'); }

addEntryBtn.addEventListener('click', ()=> createEntry());

clearBtn.addEventListener('click', ()=>{
  entries = [];
  entriesEl.innerHTML = '';
  filesEl.innerHTML = '';
  playlistTitle.value = '';
});

function gatherEntries(){
  const out = [];
  for(const e of entries){
    const el = e.el;
    const url = el.querySelector('.url').value.trim();
    if(!url) continue;
    out.push({
      url,
      title: el.querySelector('.title').value.trim(),
      attrs: el.querySelector('.attrs').value.trim(),
      duration: el.querySelector('.duration').value.trim() || '-1',
      group: el.querySelector('.group').value.trim()
    });
  }
  return out;
}

function buildEXTINF(entry){
  // #EXTINF:123 attrs,Title
  const len = Number(entry.duration) || -1;
  const attrs = entry.attrs ? ' ' + entry.attrs : '';
  const title = entry.title ? ',' + entry.title : '';
  return `#EXTINF:${len}${attrs}${title}`;
}

function downloadBlob(filename, text, mime='application/vnd.apple.mpegurl'){
  const blob = new Blob([text], {type: mime + ';charset=utf-8'});
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(()=>URL.revokeObjectURL(url),3000);
}

function showFileItem(name, text){
  const el = document.createElement('div');
  el.className = 'file';
  const pre = document.createElement('pre');
  pre.textContent = name;
  const btns = document.createElement('div');
  const dl = document.createElement('button'); dl.textContent = 'Download';
  const view = document.createElement('button'); view.textContent = 'View';
  btns.style.display='flex'; btns.style.gap='6px';
  btns.appendChild(dl); btns.appendChild(view);
  el.appendChild(pre);
  el.appendChild(btns);
  filesEl.appendChild(el);
  dl.addEventListener('click', ()=> downloadBlob(name, text, name.endsWith('.m3u')? 'audio/mpegurl' : 'application/vnd.apple.mpegurl'));
  view.addEventListener('click', ()=>{
    const w = window.open();
    w.document.write('<pre style="white-space:pre-wrap;word-wrap:break-word;font-family:monospace;">' + escapeHtml(text) + '</pre>');
  });
}

function generateSimpleM3U(list, title){
  // Extended M3U header + optional #PLAYLIST: and entries
  let out = '#EXTM3U\n';
  if(title) out += `#PLAYLIST:${title}\n`;
  for(const e of list){
    out += buildEXTINF(e) + '\n';
    out += e.url + '\n';
  }
  return out;
}

function generateHLSMedia(list, target, title){
  // HLS Media Playlist (VOD/EVENT not set automatically)
  const version = 7;
  let out = '#EXTM3U\n';
  out += `#EXT-X-VERSION:${version}\n`;
  out += `#EXT-X-TARGETDURATION:${Math.max(1, Math.ceil(Number(target)||1))}\n`;
  out += `#EXT-X-MEDIA-SEQUENCE:0\n`;
  if(title) out += `#EXT-X-PLAYLIST-TYPE:VOD\n`;
  for(const e of list){
    // If duration negative -> use -1 (live-like) but HLS requires positive for segments; allow -1 as in user's spec
    out += buildEXTINF(e) + '\n';
    out += e.url + '\n';
  }
  if(title) out += '#EXT-X-ENDLIST\n';
  return out;
}

function generateHLSMaster(streams, title){
  // streams: array of {uri, bandwidth, codecs, resolution, desc}
  let out = '#EXTM3U\n';
  if(title) out += `#PLAYLIST:${title}\n`;
  for(const s of streams){
    const params = [];
    if(s.bandwidth) params.push(`BANDWIDTH=${s.bandwidth}`);
    if(s.codecs) params.push(`CODECS="${s.codecs}"`);
    if(s.resolution) params.push(`RESOLUTION=${s.resolution}`);
    out += `#EXT-X-STREAM-INF:${params.join(',')}\n`;
    out += s.uri + '\n';
  }
  return out;
}

generateBtn.addEventListener('click', ()=>{
  filesEl.innerHTML = '';
  const list = gatherEntries();
  if(list.length === 0){
    filesEl.innerHTML = '<div class="hint">Add at least one entry (URL) to generate a playlist.</div>';
    return;
  }
  const fmt = formatSel.value;
  const title = playlistTitle.value.trim() || '';
  if(fmt === 'm3u'){
    const text = generateSimpleM3U(list, title);
    showFileItem((title||'playlist') + '.m3u', text);
  } else if(fmt === 'hls_media'){
    const text = generateHLSMedia(list, targetDuration.value, title);
    showFileItem((title||'media') + '.m3u8', text);
  } else if(fmt === 'hls_master'){
    // For master: create one media playlist per entry and a master referencing them.
    const streams = [];
    const files = [];
    list.forEach((e, i) => {
      const mediaName = `${(title||'media')}_stream${i+1}.m3u8`;
      const mediaText = generateHLSMedia([e], targetDuration.value, '');
      files.push({name: mediaName, text: mediaText});
      // Try to parse attrs for BANDWIDTH/CODECS/RESOLUTION if user provided something like bandwidth=1123000,codecs="avc1...,mp4a.40.2"
      // Fallback minimal
      const streamMeta = {uri: mediaName, bandwidth: extractAttr(e.attrs, 'BANDWIDTH') || extractAttr(e.attrs, 'bandwidth') || '', codecs: extractAttrStr(e.attrs,'CODECS') || extractAttrStr(e.attrs,'codecs') || '', resolution: extractAttr(e.attrs,'RESOLUTION') || ''};
      streams.push(streamMeta);
    });
    const masterText = generateHLSMaster(streams, title);
    // show all files
    files.forEach(f => showFileItem(f.name, f.text));
    showFileItem((title||'master') + '.m3u8', masterText);
  }
});

function extractAttr(attrs, key){
  if(!attrs) return '';
  const re = new RegExp(key + '\\s*=\\s*("?)([0-9]+)\\1', 'i');
  const m = attrs.match(re);
  return m? m[2] : '';
}
function extractAttrStr(attrs, key){
  if(!attrs) return '';
  const re = new RegExp(key + '\\s*=\\s*("?)([^",]+)\\1', 'i');
  const m = attrs.match(re);
  return m? m[2] : '';
}

// start with one entry for convenience
createEntry({url:'https://example.com/stream1.ts', title:'Stream 1', duration:'10'});
createEntry({url:'https://example.com/stream2.ts', title:'Stream 2', duration:'10'});