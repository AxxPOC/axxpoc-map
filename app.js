(function(){
'use strict';
var TYPES={
  accident:{label:'Crash',color:'#ff4d4d',glyph:'✖'},
  road_object:{label:'Object in road',color:'#ffa64d',glyph:'▲'},
  lane_closure:{label:'Lane closure',color:'#ffd24d',glyph:'⛔'},
  police:{label:'Police activity',color:'#4da6ff',glyph:'★'},
  disabled_vehicle:{label:'Disabled vehicle',color:'#ffe066',glyph:'▮'},
  hazard:{label:'Other hazard',color:'#b366ff',glyph:'⚡'}
};
var STORE_KEY='axpoc_map_v1';
var CENTER=[38.8339,-104.8214];
var FEEDS=[
  'https://services1.arcgis.com/2yz3jQTG5UkbZBase/arcgis/rest/services/RoadConditions/FeatureServer/0/query?where=1%3D1&f=geojson&outFields=*',
  'https://maps.codot.gov/api/roadconditions'
];
var store=load();
function load(){try{return JSON.parse(localStorage.getItem(STORE_KEY))||{reports:[],cleared:{}};}catch(e){return{reports:[],cleared:{}};}}
function save(){localStorage.setItem(STORE_KEY,JSON.stringify(store));}
var map=L.map('mapdiv',{zoomControl:true}).setView(CENTER,12);
L.tileLayer('https://services.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}',{
  maxZoom:19,maxNativeZoom:18,attribution:'Tiles &copy; Esri'
}).addTo(map);
L.tileLayer('https://services.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}',{
  maxZoom:19,maxNativeZoom:18,attribution:'',opacity:.95
}).addTo(map);
var reportLayer=L.layerGroup().addTo(map);
var feedLayer=L.layerGroup();
var feedOn=false, feedItems=[], feedSync=null;
var filters=new Set(Object.keys(TYPES));
var armed=null; // {type} when placing
function esc(s){return (s||'').replace(/[&<>"]/g,function(c){return{'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c];});}
function timeAgo(ts){var m=Math.round((Date.now()-ts)/60000);
  if(m<1)return'just now'; if(m<60)return m+' min ago';
  var h=Math.floor(m/60); if(h<24)return h+' hr ago'; return Math.floor(h/24)+' d ago';}
function blipHtml(r){var t=TYPES[r.type]||TYPES.hazard;
  return '<div class="blip'+(r.feed?' feed':'')+(r.status==='pending'?' pending':'')+
  '" style="width:22px;height:22px;background:'+r.feed?'':''+'"></div>';}
function markerFor(r){
  var t=TYPES[r.type]||TYPES.hazard;
  var cls='blip'+(r.feed?' feed':'')+(r.status==='pending'?' pending':'');
  var bg=r.feed?'transparent':t.color;
  var html='<div class="'+cls+'" style="width:24px;height:24px;background:'+bg+
    (r.feed?';border-color:'+t.color:'')+'">'+(r.feed?'':'<span>'+t.glyph+'</span>')+'</div>';
  return L.marker([r.lat,r.lng],{icon:L.divIcon({html:html,className:'',iconSize:[24,24]})});
}
function popupHtml(r){
  var t=TYPES[r.type]||TYPES.hazard;
  var h='<div class="pop"><h4 style="color:'+t.color+'">'+esc(t.label)+(r.feed?' <small>(CDOT 511)</small>':'')+
    (r.status==='pending'?' <small style="color:#ffd24d">— awaiting confirm</small>':'')+'</h4>'+
    '<div class="meta">'+timeAgo(r.ts)+(r.note?' &middot; '+esc(r.note):'')+'</div>'+
    '<div class="btns">'+
    (r.status==='pending'?'<button class="ok" data-a="confirm" data-id="'+r.id+'">Confirm</button>':'')+
    '<button class="clr" data-a="clear" data-id="'+r.id+'">Clear</button></div></div>';
  return h;
}
function refresh(){
  reportLayer.clearLayers(); feedLayer.clearLayers();
  store.reports.forEach(function(r){ if(r.status==='cleared')return;
    var m=markerFor(r); m.bindPopup(popupHtml(r)); reportLayer.addLayer(m); m._rid=r.id; r._m=m;});
  if(feedOn) feedItems.forEach(function(r){ if(store.cleared[r.id])return;
    var m=markerFor(r); m.bindPopup(popupHtml(r)); feedLayer.addLayer(m); m._rid=r.id; r._m=m;});
  renderList(); renderStatus();
}
function visible(r){return filters.has(r.type);}
function renderList(){
  var el=document.getElementById('list'); var rows=[];
  var act=store.reports.filter(function(r){return r.status!=='cleared'&&visible(r);});
  var fd=feedOn?feedItems.filter(function(r){return !store.cleared[r.id]&&visible(r);}):[];
  act.forEach(function(r){rows.push({r:r,kind:'local'});});
  fd.forEach(function(r){rows.push({r:r,kind:'feed'});});
  if(!rows.length){el.innerHTML='<div style="padding:14px;color:var(--muted);font-size:12px">Nothing reported yet. Tap “+ Report an issue” to place the first blip.</div>';return;}
  el.innerHTML=rows.map(function(o){var r=o.r,t=TYPES[r.type]||TYPES.hazard;
    return '<div class="item'+(r.status==='pending'?' pending':'')+'" data-kind="'+o.kind+'" data-id="'+r.id+'">'+
    '<div class="row1"><div class="glyph" style="background:'+t.color+'">'+t.glyph+'</div>'+
    '<div class="lbl">'+esc(t.label)+(r.status==='pending'?'<span class="flag">PENDING</span>':'')+'</div>'+
    '<div class="src">'+(r.feed?'511':'local')+'</div></div>'+
    '<div class="row2">'+esc(r.note||'No note')+'</div>'+
    '<div class="row3">'+timeAgo(r.ts)+'</div></div>';}).join('');
  Array.prototype.forEach.call(el.querySelectorAll('.item'),function(d){
    d.onclick=function(){var o=rows.filter(function(x){return x.r.id===d.dataset.id;})[0];if(!o)return;
      if(o.r._m){map.setView([o.r.lat,o.r.lng],Math.max(map.getZoom(),15));o.r._m.openPopup();}};});
}
function renderStatus(){
  var n=store.reports.filter(function(r){return r.status!=='cleared';}).length;
  var s=document.getElementById('status');
  var line='Blips active: '+n;
  if(feedOn){ line+=' &middot; 511 overlay: '+feedItems.length+' item(s)'+
    (feedSync?' &middot; synced '+new Date(feedSync).toLocaleTimeString():''); }
  else line+=' &middot; 511 overlay off';
  s.innerHTML=line;
}
document.getElementById('chips').innerHTML=Object.keys(TYPES).map(function(k){
  var t=TYPES[k]; return '<div class="chip on" data-t="'+k+'"><span class="dot" style="background:'+t.color+'"></span>'+t.label+'</div>';}).join('');
Array.prototype.forEach.call(document.querySelectorAll('.chip'),function(c){
  c.onclick=function(){var k=c.dataset.t;
    if(filters.has(k)){filters.delete(k);c.classList.remove('on');}else{filters.add(k);c.classList.add('on');}
    refresh();};});
var btn=document.getElementById('reportBtn'), cross=document.getElementById('crosshair');
btn.onclick=function(){
  if(armed){armed=null;btn.textContent='+ Report an issue';btn.classList.remove('armed');cross.style.display='none';return;}
  var keys=Object.keys(TYPES);
  var pick=prompt('Report type? Type a number:\n'+keys.map(function(k,i){return (i+1)+'. '+TYPES[k].label;}).join('\n'),'1');
  if(!pick)return; var i=parseInt(pick,10)-1;
  if(!(i>=0&&i<keys.length)){alert('Not a valid number.');return;}
  armed={type:keys[i]}; btn.textContent='Tap the map to place · '+TYPES[armed.type].label+' (tap to cancel)';
  btn.classList.add('armed'); cross.style.display='block';
};
map.on('click',function(e){
  if(!armed)return;
  var note=prompt('Note (optional, e.g. "northbound near Fillmore"):')||'';
  var r={id:'l'+Date.now()+Math.floor(Math.random()*999),type:armed.type,lat:e.latlng.lat,lng:e.latlng.lng,
    note:note,ts:Date.now(),status:'pending',feed:false};
  store.reports.push(r); save();
  armed=null; btn.textContent='+ Report an issue'; btn.classList.remove('armed'); cross.style.display='none';
  refresh(); var m=r._m; if(m) setTimeout(function(){m.openPopup();},50);
});
document.addEventListener('click',function(ev){
  var b=ev.target.closest&&ev.target.closest('button[data-a]'); if(!b)return;
  var id=b.dataset.id, a=b.dataset.a;
  if(a==='confirm'){var r=find(id); if(r){r.status='active';save();refresh();}}
  if(a==='clear'){clearOne(id);}
});
function find(id){var i;for(i=0;i<store.reports.length;i++)if(store.reports[i].id===id)return store.reports[i];
  for(i=0;i<feedItems.length;i++)if(feedItems[i].id===id)return feedItems[i];return null;}
function clearOne(id){
  var r=find(id); if(!r)return;
  if(r.feed){store.cleared[id]=Date.now();save();}
  else{r.status='cleared';save();}
  map.closePopup(); refresh();
}
var feedBtn=document.getElementById('feedBtn');
feedBtn.onclick=function(){feedOn=!feedOn;feedBtn.classList.toggle('on',feedOn);
  if(feedOn&&!feedItems.length)syncFeed(); else refresh();};
function syncFeed(){
  var done=false;
  FEEDS.forEach(function(url){
    if(done)return;
    fetch(url).then(function(res){if(!res.ok)throw 0;return res.json();}).then(function(j){
      if(done)return; done=true;
      var items=parse(j);
      feedItems=items; feedSync=Date.now(); refresh();
    }).catch(function(){});
  });
  setTimeout(function(){ if(!done){feedSync=feedSync||null; renderStatus();
    var s=document.getElementById('status');
    if(feedOn&&!feedItems.length&&!done){ s.innerHTML+=' &middot; feed unreachable from the browser (will proxy through Velo)'; } },6000);
}
function parse(j){
  var out=[],f;
  function push(lat,lng,props){
    if(lat==null||lng==null)return;
    if(lat<36.9||lat>41.1||lng<-109.1||lng>-102) return;
    var id='511_'+(props.id||props.ID||props.OBJECTID||props.GlobalID||Math.abs(Math.round(lat*1e4))+'x'+Math.round(lng*1e4));
    if(store.cleared[id])return;
    var title=props.title||props.EventTitle||props.roadName||props.RoadName||props.EVENT_TITLE||'CDOT event';
    var desc=props.description||props.Description||props.eventDescription||props.message||'';
    out.push({id:id,type:'lane_closure',lat:lat,lng:lng,note:(title+' — '+desc).slice(0,160),
      ts:Date.now(),status:'active',feed:true});
  }
  if(j&&j.type==='FeatureCollection'&&j.features){ j.features.forEach(function(ft){ if(ft.geometry){ push(ft.geometry.coordinates[1],ft.geometry.coordinates[0],ft.properties||{});} }); }
  else if(j&&Array.isArray(j)){ j.forEach(function(e){push(e.latitude||e.lat,e.longitude||e.lng||e.lon,e);}); }
  return out;
}
setInterval(function(){ if(feedOn) syncFeed(); },300000);
refresh();
})();