'use strict';
const KEY='ruefner-pong-v1';
const COM_NAMES=['Anfänger','Amateur','Fortgeschritten','Profi','Legende','Unbesiegbar'];
function comDifficultyLabel(g,playerId){return g?.kind==='training'&&playerId==='COM'&&Number.isInteger(Number(g.difficulty))&&COM_NAMES[Number(g.difficulty)]?`<small style="display:block;font-size:.72em;font-weight:400;opacity:.8;margin-top:3px">${esc(COM_NAMES[Number(g.difficulty)])}</small>`:'';}
const COM_HIT=[.15,.25,.35,.45,.60,.90];
const COM_RERACK=[.15,.25,.4,.6,.8,.95];
const COM_TRICK=[.15,.25,.35,.45,.60,.90];
// Die Muster sind exakt den Zeichnungen auf den Reglement-Seiten 5–6 entnommen.
// Reihe 0 zeigt zur Tischmitte, die letzte Reihe steht an der hinteren Tischkante.
const formationPatterns={
  10:[[[0,0],[1,-.5],[1,.5],[2,-1],[2,0],[2,1],[3,-1.5],[3,-.5],[3,.5],[3,1.5]]],
  6:[[[0,0],[1,-.5],[1,.5],[2,-1],[2,0],[2,1]]],
  5:[[[0,-.5],[0,.5],[1,-1],[1,0],[1,1]],[[0,0],[1,-.5],[1,.5],[2,-1],[2,0]],[[0,0],[1,-.5],[1,.5],[2,0],[2,1]]],
  4:[[[0,0],[1,-.5],[1,.5],[2,0]]],
  3:[[[0,0],[1,-.5],[1,.5]]],
  2:[[[0,0],[1,-.5]],[[0,0],[1,.5]],[[0,-.5],[0,.5]]],
  1:[[[0,0]]]
};
const variantNames={6:['Grosse Pyramide'],5:['Full House 1','Full House 2','Full House 3'],4:['Vagina'],3:['Kleine Pyramide'],2:['Paar 1','Paar 2','Paar 3']};
let db=load(),view='home',match=null,ui={},pendingStart=null,completedMatchSummary=null;
let kot=null; // Der verbindliche Turnierstand liegt in Supabase.
let kingOpenRows=[],kingOpenLoaded=false,kingOpenLoading=false,kingOpenError='',kingBusy=false,kingClockOffset=0,kingChecking=false;
let kingControlToken=null;
let kotWinnersOnline=[],kotWinnersLoading=false,kotWinnersLoaded=false,kotWinnersError='',kotWinnersRequest=null;
// Nur Darstellung: echte Supabase-Rolle bleibt unverändert.
let playerPreview=false;
function visibleRole(){return playerPreview&&onlineNavRole==='admin'?'player':onlineNavRole;}
function leavePlayerPreview(){location.href='online.html';}
let selectedProfileId=null,profileZoom=false,profileStatusSaving=false,profileStatusEditor=false;
let trickFlashTimer=null;
let pantsFlashTimer=null;
function showPantsFlash(label){
 ui.pantsFlash={label,until:Date.now()+5000};
 clearTimeout(pantsFlashTimer);
 pantsFlashTimer=setTimeout(()=>{ui.pantsFlash=null;if(view==='game')render()},5050);
}
function dismissPantsFlash(e){
 if(e){e.preventDefault();e.stopPropagation();}
 ui.pantsFlash=null;clearTimeout(pantsFlashTimer);
 if(view==='game')render();
}
function recordPantsHit(side,c){
 // Der COM zieht niemals die Hose runter. Zustand ist pro Spieler/Spiel.
 if(match.kind==='training'&&match.turn===1)return;
 const state=match.pants||(match.pants=[{firstHit:false,down:false},{firstHit:false,down:false}]);
 const st=state[match.turn];
 if(!st.firstHit){
  st.firstHit=true;
  match.sides[match.turn].achievementFirstHitDone=true;
  // Index 4 ist der exakte Mittelbecher der anfänglichen 10er-Pyramide.
  if(c===4){st.down=true;match.sides[match.turn].achievementPantsActive=true;match.sides[match.turn].achievementPantsStartTurn=match.sides[match.turn].turns;showPantsFlash('👖⬇️ PANTS DOWN!');}
 }else if(st.down){st.down=false;match.sides[match.turn].achievementPantsActive=false;showPantsFlash('👖⬆️ HOSE HOCH!');}
}

function dismissTrickFlash(){if(!ui.trickFlash)return;ui.trickFlash=null;clearTimeout(trickFlashTimer);if(view==='game')render()}
function showTrickFlash(label){ui.trickFlash={label,until:Date.now()+5000};clearTimeout(trickFlashTimer);trickFlashTimer=setTimeout(()=>{ui.trickFlash=null;if(view==='game')render()},5050)}
function load(){try{const v=JSON.parse(localStorage.getItem(KEY));if(v&&v.players&&v.games&&v.leagues)return v}catch(e){}return {players:[],games:[],leagues:[],current:null,admin:null,record:{}}}
function save(){localStorage.setItem(KEY,JSON.stringify(db))}
function id(){return Math.random().toString(36).slice(2,10)}
function esc(s){return String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}
function player(i){return db.players.find(p=>p.id===i)}
function name(i){return i==='COM'?'Rüfner 3000':(player(i)?.name||'Unbekannt')}
function markAvatarVerified(pid){const p=player(pid);if(p&&!p.photoUploaded){p.photoUploaded=true;save();}}
function avatar(i){if(i==='COM')return `<span class="avatar"><img src="ruefner-avatar.jpg" alt="Rüfner 3000"></span>`;const p=player(i),cfg=window.RUEFNER_SUPABASE;const url=p?.onlineId&&cfg?.url?cfg.url+'/storage/v1/object/public/player-avatars/'+encodeURIComponent(p.onlineId)+'/avatar.jpg'+(p.photo?.includes('?v=')?'?v='+encodeURIComponent(p.photo.split('?v=')[1]):''):p?.photo;return `<span class="avatar">${url?`<img src="${esc(url)}" alt="" onload="markAvatarVerified('${esc(i)}')" onerror="this.style.display='none';this.parentElement.textContent='${esc((p?.name||'?').slice(0,1).toUpperCase())}'">`:esc((p?.name||'🤖').slice(0,1).toUpperCase())}</span>`}
function activeLeague(){return db.leagues.find(l=>!l.closed)}
function isAdmin(){return db.current===db.admin}
function reigningChampion(){const finished=db.leagues.filter(l=>l.online&&champion(l)).sort((a,b)=>new Date(b.created)-new Date(a.created));return finished.length?champion(finished[0]):null}
function go(v){
 if(view==='spectator'&&v!=='spectator'){watchId=null;liveStatsOpen=false;}
 if((v==='king'||v==='kingArchive')&&!onlineUserId)return showAppAlert('Bitte zuerst unter 🔐 Online anmelden.');
 if(v==='friendArchive'){archiveExpanded=false;loadFriendArchive();}
 if(v==='kingArchive'){kingArchiveExpanded=false;kingArchiveOpen.clear();loadKingArchive();}
 if(v==='home'){
  if(kot&&!match&&!archiveReturn){kot=null;kingControlToken=null;if(completedMatchSummary?.kind==='king')completedMatchSummary=null;}
  refreshLive();
 }
 if(v==='king'&&!kot){kingOpenLoaded=false;loadKingOpen();}
 if(view===v&&v!=='profiles'){render();return;}
 window.history.pushState({ruefnerView:v,profileId:selectedProfileId},'','#'+v);
 view=v;ui={};profileZoom=false;render();
 if(v==='stats'&&onlineUserId)setTimeout(()=>{refreshCloudResults();refreshPlOnline();loadKotWinners(true)},0);
 if(v==='league'||(v==='profiles'&&onlineUserId))setTimeout(()=>loadPlOnline(true),0);
}
function openPlayerProfile(pid){
 selectedProfileId=pid;profileZoom=false;profileStatusEditor=false;
 window.history.pushState({ruefnerView:'profileDetail',profileId:pid},'','#profile-'+encodeURIComponent(pid));
 view='profileDetail';ui={};render();if(onlineUserId)setTimeout(()=>loadPlOnline(true),0);
}
function closeProfileZoom(){profileZoom=false;render()}
function openProfileZoom(){profileZoom=true;render()}
window.addEventListener('popstate',()=>{
 // Keep the prank visible during internal history navigation; never trap system Back.
 if(document.getElementById('ruefner-anticheat'))return;
 if(plCelebration){window.history.pushState({ruefnerView:view},'','#'+view);return;}
 if(view==='spectator'){if(liveStatsOpen){liveStatsOpen=false;render();window.history.pushState({ruefnerView:'spectator'},'','#spectator');}else{watchId=null;watchRow=null;view='home';ui={};render();refreshLive();}return;}
 if(view==='matchSummary'&&archiveReturn){restoreArchiveParent();return;}
 // Device/browser Back closes the live statistics overlay without leaving the match.
 if(view==='game'&&match&&liveStatsOpen){
  window.history.pushState({ruefnerView:'game'},'','#game');
  closeLiveStats();
  return;
 }
 if(profileZoom){profileZoom=false;window.history.pushState({ruefnerView:view,profileId:selectedProfileId},'','#'+view);render();return;}
 if(appDialog){appDialog=null;window.history.pushState({ruefnerView:view,profileId:selectedProfileId},'','#'+view);render();return;}
 if(view==='game'&&match){
  window.history.pushState({ruefnerView:'game'},'','#game');
  if(cloudSaving||match.kingOnlineSaved||match.plOnlineSaved)return;
  cancelMatch();return;
 }
 const target=window.history.state;
 // PL-Detailansicht: Geräte-Zurücktaste führt immer zur PL-Statistik,
 // auch wenn ein älterer History-Eintrag noch auf das Hauptmenü zeigt.
 if(view==='plPlayerDetail'){
  view='stats';ui={};selectedProfileId=null;
  window.history.replaceState({ruefnerView:'stats'},'','#stats');
  render();
  if(onlineUserId)setTimeout(()=>{refreshCloudResults();refreshPlOnline();loadKotWinners(true)},0);
  return;
 }
 view=target?.ruefnerView||'home';selectedProfileId=target?.profileId||null;
 if(view==='playerStats'&&target?.playerStatsId)ui.playerStats=target.playerStatsId;
 if(!['home','profiles','profileDetail','training','friendship','league','stats','playerStats','plPlayerDetail','rules','game','history','firstThrow','matchSummary','king','friendArchive','kingArchive'].includes(view))view='home';
 if(view==='game'&&!match)view='home';
 if(view==='home'&&kot&&!match){kot=null;kingControlToken=null;if(completedMatchSummary?.kind==='king')completedMatchSummary=null;}
 if(view==='king'&&!kot){kingOpenLoaded=false;loadKingOpen();}
 if(view==='matchSummary'&&!completedMatchSummary){view='home';window.history.replaceState({ruefnerView:'home'},'','#home');}
 if(view==='league'&&target?.archiveLeagueId){showArchived(target.archiveLeagueId,false);return;}
 ui={};
 if(view==='plPlayerDetail'&&target?.plDetail)ui.plDetail=target.plDetail;
 if(view==='playerStats'&&target?.playerStatsId)ui.playerStats=target.playerStatsId;
 render();
});
function btn(text,fn,cls=''){return `<button class="btn ${cls}" onclick="${fn}">${text}</button>`}
let onlineNavRole=null,onlineNavName='',onlineUserId=null;
function header(){
 if(playerPreview)return `<div class="top"><div class="brand" onclick="go('home')" style="cursor:pointer"><span class="brand-lines"><span class="brand-main">Rüfner</span><span class="brand-accent">Beer Pong</span></span></div><div class="top-actions">${btn('☰ Menü',"go('home')",'secondary')}</div></div><div class="notice" style="margin:10px 0;text-align:center">👁 Spieleransicht – Vorschau ${btn('↩ Zur Admin-Zentrale','leavePlayerPreview()','secondary')}</div>`;
 const account=onlineNavRole==='player'?'<a class="btn secondary" href="online.html?logout=1">🚪 Abmelden</a>':`<a class="btn secondary" href="online.html">${visibleRole()==='admin'?'👑 Admin':'🔐 Online'}</a>`;
 return `<div class="top"><div class="brand" onclick="go('home')" style="cursor:pointer"><span class="brand-lines"><span class="brand-main">Rüfner</span><span class="brand-accent">Beer Pong</span></span></div><div class="top-actions">${btn('☰ Menü',"go('home')",'secondary')}${account}</div></div>`;
}
function render(){recordVisibleFormations();queueLivePublish();const root=document.getElementById('app');let body='';try{body=({home,profiles,profileDetail,training,friendship,league,stats,playerStats,plPlayerDetail:plPlayerStats,rules,game,history:historyPage,firstThrow,matchSummary:matchSummaryPage,king:kingPage,friendArchive,kingArchive,spectator:spectatorPage})[view]?.()||home()}catch(e){body=`<div class="notice">Fehler: ${esc(e.message)}</div>${btn('Zurück',"go('home')")}`};root.innerHTML=`<div class="shell ${['game','spectator'].includes(view)?'shell-game':''}" ${plCelebration?'inert':''}>${['game','spectator'].includes(view)?'':header()}${body}${['game','spectator'].includes(view)?'':'<footer>Rüfner Beer Pong</footer>'}</div>${appDialogMarkup()}${profileZoomMarkup()}${profileStatusEditorMarkup()}${plChampionBannerMarkup()}`}
let appDialog=null,plCelebration=null;
function plChampionBannerMarkup(){
 if(!plCelebration)return '';
 const ready=Date.now()>=plCelebration.unlockAt;
 const colors=['#ffd36b','#fff3be','#ffa83e','#5fdaff','#ff7e88','#7cf0ac'];
 const confetti=ready?'':Array.from({length:42},(_,i)=>`<i style="--x:${(i*73+17)%100}%;--delay:${(i%13)*.09}s;--fall:${2.8+(i%7)*.28}s;--spin:${360+(i%5)*180}deg;--drift:${(i%2?1:-1)*(25+i%8*12)}px;background:${colors[i%colors.length]}"></i>`).join('');
 return `<div class="pl-champion-overlay" role="dialog" aria-modal="true" aria-label="Premier League Sieger"><div class="pl-confetti" aria-hidden="true">${confetti}</div><div class="pl-champion-card"><div class="pl-champion-trophy">🏆</div><div class="pl-champion-kicker">PREMIER LEAGUE CHAMPION</div><h2>${esc(name(plCelebration.winner))}</h2><p>hat die Premier League gewonnen!</p><div class="pl-champion-score">${plCelebration.wins} : ${plCelebration.losses}</div><p class="muted">Herzlichen Glückwunsch!</p><button class="btn pl-champion-continue" onclick="closePlCelebration()" ${ready?'':'disabled'}>${ready?'Weiter':'Weiter in 5 Sekunden'}</button></div></div>`;
}
function showPlCelebration(receipt){
 if(!receipt?.champion)return;
 plCelebration={winner:plLocalId(receipt.champion),wins:Number(receipt.wins),losses:Number(receipt.losses),unlockAt:Date.now()+5000};
 render();
 setTimeout(()=>{if(plCelebration)render()},5000);
}
function closePlCelebration(){
 if(!plCelebration||Date.now()<plCelebration.unlockAt)return;
 plCelebration=null;render();
}
function showAppAlert(message){appDialog={type:'alert',message:String(message)};render();}
function showAppConfirm(message,onAccept,labels={}){appDialog={type:'confirm',message:String(message),onAccept,...labels};render();}
function closeAppDialog(){appDialog=null;render();}
function acceptAppDialog(){const action=appDialog?.onAccept;appDialog=null;if(action)action();else render();}
function appDialogMarkup(){if(!appDialog)return '';if(appDialog.type==='formation')return formationDetailMarkup();return `<div class="app-dialog-backdrop" role="dialog" aria-modal="true" aria-label="Hinweis"><div class="app-dialog-card"><div class="app-dialog-icon">${appDialog.type==='confirm'?'⚠️':'🍻'}</div><h2>${esc(appDialog.title||(appDialog.type==='confirm'?'Bist du sicher?':'Hinweis'))}</h2><p>${esc(appDialog.message).replace(/\n/g,'<br>')}</p><div class="app-dialog-buttons">${appDialog.type==='confirm'?(appDialog.cancelFirst?btn(esc(appDialog.cancelText||'Abbrechen'),'closeAppDialog()','secondary')+btn(esc(appDialog.acceptText||'Ja, Spiel verlassen'),'acceptAppDialog()','danger'):btn(esc(appDialog.acceptText||'Ja, Spiel verlassen'),'acceptAppDialog()','danger')+btn(esc(appDialog.cancelText||'Weiterspielen'),'closeAppDialog()','secondary')):btn('OK','closeAppDialog()')}</div></div></div>`;}
function home(){return `<div class="welcome-mini">${db.current?`${avatar(db.current)}<strong>Willkommen zurück, ${esc(name(db.current))}! 🍻</strong>`:`<strong>Willkommen bei Rüfner Beer Pong! 🍻</strong>`}</div>${liveHomeMarkup()}<div class="grid">${[['🤖','Training','Du gegen Rüfner 3000. Privat, ohne Statistik.','training'],['🏓','Freundschaftsspiel','Echte Duelle mit gemeinsamer Statistik.','friendship'],['🏆','Premier League','15 Nights und ein grosses Finale.','league'],['📊','Statistiken','Ranglisten, Bomben und direkte Duelle.','stats'],['👤','Profile','Spieler verwalten und Profilbild ändern.','profiles'],['📖','Regeln','Das Rüfner Beer Pong Reglement.','rules']].map(a=>`<button class="card action" onclick="go('${a[3]}')"><div class="emoji">${a[0]}</div><h3>${a[1]}</h3><p>${a[2]}</p></button>`).join('')}<button class="card action" onclick="go('king')"><div class="emoji">👑</div><h3>King of the Table</h3><p>Drei Siege in Folge – hol dir den Thron!</p></button></div>`}
function profileImageUrl(pid){
 if(pid==='COM')return 'ruefner-avatar.jpg';
 const p=player(pid),cfg=window.RUEFNER_SUPABASE;
 if(!p)return '';
 if(p.onlineId&&cfg?.url){const base=cfg.url+'/storage/v1/object/public/player-avatars/'+encodeURIComponent(p.onlineId)+'/avatar.jpg';return base+(p.photo?.includes('?v=')?'?v='+encodeURIComponent(p.photo.split('?v=')[1]):'');}
 return p.photo||'';
}
function profiles(){
 if(!onlineDirectoryLoaded&&!onlineDirectoryLoading&&!onlineDirectoryError)setTimeout(loadOnlinePlayers,0);
 if(!onlineUserId)return `<div class="section"><h2>👥 Spielerprofile</h2></div><div class="notice">Bitte zuerst online anmelden.</div>${btn('🔐 Anmelden',"location.href='online.html'")}`;
 const players=db.players.filter(p=>p.onlineId&&!p.isDeleted).filter((p,i,arr)=>arr.findIndex(x=>x.onlineId===p.onlineId)===i).sort((a,b)=>a.name.localeCompare(b.name,'de'));
 return `<div class="section"><h2>👥 Spielerprofile</h2><p class="muted">Alle registrierten Spieler · Profil antippen, um mehr zu sehen.</p></div>${onlineDirectoryError?`<div class="notice">${esc(onlineDirectoryError)}</div>`:''}${onlineDirectoryLoading?'<p class="muted">Spieler werden geladen …</p>':''}<div class="profile-directory">${players.map(p=>`<button class="profile-list-card" onclick="openPlayerProfile('${esc(p.id)}')">${avatar(p.id)}<span class="profile-list-name">${esc(p.name)} ${reigningChampion()===p.id?'👑':''}</span><span class="profile-list-arrow">›</span></button>`).join('')}</div>`;
}
function profileDetail(){
 const p=player(selectedProfileId);
 if(!p||p.isDeleted)return `<div class="notice">Dieses Profil ist nicht mehr verfügbar.</div>${btn('Zu den Profilen',"go('profiles')")}`;
 const own=!!onlineUserId&&p.onlineId===onlineUserId;
 const status=p.status||'';
 return `<div class="section"><h2>👤 Spielerprofil</h2></div><div class="card profile-detail"><button class="profile-photo-button" onclick="openProfileZoom()" aria-label="Profilbild vergrössern">${avatar(p.id)}</button><h2>${esc(p.name)} ${reigningChampion()===p.id?'👑':''}</h2><div class="profile-status">${status?`<p>${esc(status)}</p>`:own?'':'<p class="muted">Noch kein Status eingetragen.</p>'}</div>${own?`<div class="profile-edit-buttons">${btn('📷 Profilbild ändern',"document.getElementById('ownPhotoInput').click()",'secondary')}${btn('✏️ Status ändern','openProfileStatusEditor()','secondary')}</div><input id="ownPhotoInput" type="file" accept="image/*" style="display:none" onchange="photoProfile(event)"><div id="photoStatus" class="muted"></div>`:''}</div>`;
}
function openProfileStatusEditor(){
 const p=player(selectedProfileId);
 if(!p||!onlineUserId||p.onlineId!==onlineUserId)return;
 profileStatusEditor=true;render();
}
function closeProfileStatusEditor(){profileStatusEditor=false;render()}
function profileStatusEditorMarkup(){
 if(!profileStatusEditor)return '';
 const p=player(selectedProfileId);
 if(!p||p.onlineId!==onlineUserId)return '';
 return `<div class="app-dialog-backdrop" role="dialog" aria-modal="true" aria-label="Status ändern"><div class="app-dialog-card profile-status-editor"><h2>Status ändern</h2><textarea id="ownProfileStatus" maxlength="160" rows="4" placeholder="Dein Status …">${esc(p.status||'')}</textarea><div class="app-dialog-buttons">${btn(profileStatusSaving?'Speichert …':'Speichern','saveProfileStatus()')}${btn('Abbrechen','closeProfileStatusEditor()','secondary')}</div></div></div>`;
}
function profileZoomMarkup(){
 if(!profileZoom)return '';
 const url=profileImageUrl(selectedProfileId),p=player(selectedProfileId);
 return `<div class="profile-zoom-overlay" role="dialog" aria-modal="true" aria-label="Profilbild" onclick="closeProfileZoom()"><button class="profile-zoom-close" onclick="closeProfileZoom()">✕</button>${url?`<img src="${esc(url)}" alt="Profilbild von ${esc(p?.name||'Spieler')}" onclick="event.stopPropagation()">`:`<div class="profile-zoom-placeholder">${esc((p?.name||'?').slice(0,1))}</div>`}</div>`;
}
async function saveProfileStatus(){
 const p=player(selectedProfileId),field=document.getElementById('ownProfileStatus');
 if(!p||p.onlineId!==onlineUserId||!field)return showAppAlert('Nur dein eigenes Profil darfst du bearbeiten.');
 const status=field.value.trim();if(status.length>160)return showAppAlert('Maximal 160 Zeichen erlaubt.');
 profileStatusSaving=true;
 try{
  const {client,user}=await cloudUser();if(user.id!==p.onlineId)throw Error('Falsches Konto.');
  const {error}=await client.rpc('ruefner_set_profile_status',{new_status:status});
  if(error)throw error;
  p.status=status;save();profileStatusSaving=false;profileStatusEditor=false;render();
 }catch(e){profileStatusSaving=false;showAppAlert('Status konnte nicht gespeichert werden: '+(e.message||e)+'. Bitte zuerst die V4.5-SQL-Datei in Supabase ausführen.');}
}
// Nur das authentifizierte Online-Profil darf das eigene Foto bearbeiten.
async function photoProfile(e){
 const f=e.target.files?.[0];if(!f)return;
 if(!onlineUserId)return showAppAlert('Bitte online anmelden.');
 if(!f.type.startsWith('image/'))return showAppAlert('Bitte ein Bild auswählen.');
 if(f.size>4e6)return showAppAlert('Bitte ein Bild unter 4 MB wählen.');
 try{
  const {client,user}=await cloudUser();if(user.id!==onlineUserId)throw Error('Anmeldung stimmt nicht überein.');
  const image=await new Promise((resolve,reject)=>{const r=new FileReader();r.onerror=reject;r.onload=()=>{const im=new Image();im.onerror=reject;im.onload=()=>{const c=document.createElement('canvas');c.width=c.height=960;const ctx=c.getContext('2d');const z=Math.min(im.width,im.height);ctx.drawImage(im,(im.width-z)/2,(im.height-z)/2,z,z,0,0,960,960);c.toBlob(blob=>blob?resolve(blob):reject(Error('Bild konnte nicht verarbeitet werden.')),'image/jpeg',.88)};im.src=r.result};r.readAsDataURL(f)});
  const path=user.id+'/avatar.jpg';const {error}=await client.storage.from('player-avatars').upload(path,image,{contentType:'image/jpeg',upsert:true});if(error)throw error;
  const url=client.storage.from('player-avatars').getPublicUrl(path).data.publicUrl+'?v='+Date.now();
  const p=db.players.find(x=>x.onlineId===user.id);if(p){p.photo=url;p.photoUploaded=true;p.avatarCloudUploaded=true;save();}render();
 }catch(err){showAppAlert('Profilbild konnte nicht online gespeichert werden: '+(err.message||err)+'\nBitte zuerst die beiliegende Supabase-SQL-Einrichtung ausführen.');}
}
function requireProfile(){if(!onlineUserId||!db.players.some(p=>p.id===db.current&&p.onlineId===onlineUserId)){go('profiles');return false}return true}
// KING OF THE TABLE – Einzelmatches zählen zur gemeinsamen Online-Statistik.
function kingHistoryButton(){return `<div class="panel">${btn('📜 Spielverlauf',"go('kingArchive')",'secondary')}</div>`}
function kingPage(){
 if(!onlineUserId)return '<div class="panel">Bitte zuerst online anmelden.</div>';
 if(!onlineDirectoryLoaded&&!onlineDirectoryLoading&&!onlineDirectoryError)setTimeout(loadOnlinePlayers,0);
 if(!kot){
  const ps=kingAvailablePlayers();
  const max=ps.length;
  if(!ui.kingCount)ui.kingCount=Math.min(3,max);
  const count=Math.min(ui.kingCount,max);
  const opts=(selected)=>ps.map(p=>`<option value="${esc(p.id)}" ${p.id===selected?'selected':''}>${esc(p.name)}</option>`).join('');
  const selected=Array.isArray(ui.kingSelected)?ui.kingSelected:[];
  const pickers=Array.from({length:count},(_,i)=>{
   const color=i===0?'#69baff':i===1?'#ff788e':'#c0d0d8';
   const pid=selected[i]&&ps.some(p=>p.id===selected[i])?selected[i]:ps[i]?.id;
   return `<div class="field"><label style="color:${color};font-weight:800">Spieler ${i+1}${i>1?' · Warteschlange':''}</label><select class="kot-player-select" data-slot="${i}" onchange="kingSelectionChanged()">${opts(pid)}</select></div>`;
  }).join('');
  return `<div class="section"><h2>👑 King of the Table</h2><p class="muted">Wer gewinnt, bleibt am Tisch. Wer verliert, macht Platz für den nächsten Herausforderer. Wer drei Spiele in Folge gewinnt, wird zum King of the Table gekrönt und erhält die entsprechende Auszeichnung.</p></div>${kingOpenMarkup()}<div class="panel"><h3>Teilnehmer wählen</h3>${onlineDirectoryLoading?'<p class="muted">Online-Spieler werden geladen …</p>':onlineDirectoryError?`<p class="notice">${esc(onlineDirectoryError)}</p>${btn('Erneut versuchen','reloadOnlinePlayers()','secondary')}`:''}${pickers}<div class="row" style="margin:12px 0">${count<max?btn('＋ Spieler hinzufügen','kingAddPlayer()','secondary'):''}${count>3?btn('− Letzten Spieler entfernen','kingRemovePlayer()','secondary'):''}</div>${btn(kingBusy?'Bitte warten …':'Neues Turnier starten','kingCreate()')}</div>${kingHistoryButton()}`;
 }
 const active=kot.current?`<p>Aktuell: <strong>${esc(name(kot.current[0]))} gegen ${esc(name(kot.current[1]))}</strong></p>${btn(kingBusy?'Bitte warten …':'Match starten','kingStart()')}`:'';
 return `<div class="section"><h2>👑 King of the Table</h2><p class="muted">Drei Siege in Folge gewinnen.</p></div><div class="panel">${kot.winner?`<h2>👑 ${esc(name(kot.winner))} ist King of the Table!</h2>`:active}<p>Aktuelle Siegesserie: ${kot.streak} · Gespielte Matches: ${kot.matches}</p><h3>Warteschlange</h3><p>${kot.queue.map(x=>esc(name(x))).join(' → ')||'–'}</p>${!kot.winner&&kot.current&&kot.queue.length?btn('⏭ Nächsten Spieler überspringen','kingSkip()','secondary'):''}${kot.winner?btn('Neuen Durchgang','kingReset()'):kingBetweenControls()}</div>${kingManagementMarkup()}${kingHistoryButton()}`;
}
function kingSelectionChanged(){ui.kingSelected=[...document.querySelectorAll('.kot-player-select')].map(x=>x.value);}
function kingAddPlayer(){
 kingSelectionChanged();
 const available=kingAvailablePlayers();
 if((ui.kingCount||3)>=available.length)return;
 ui.kingCount=(ui.kingCount||3)+1;
 const unused=available.find(p=>!ui.kingSelected.includes(p.id));
 ui.kingSelected.push(unused?.id||available[ui.kingCount-1]?.id);
 render();
}
function kingRemovePlayer(){kingSelectionChanged();if((ui.kingCount||3)<=3)return;ui.kingCount--;ui.kingSelected.pop();render();}
function kingAvailablePlayers(){return db.players.filter(p=>p.onlineId&&!p.isDeleted&&!p.isBlocked).filter((p,i,arr)=>arr.findIndex(q=>q.onlineId===p.onlineId)===i);}
function kingName(uid){return name(plLocalId(uid));}
function kingActiveRows(){return kingOpenRows.filter(r=>r.lineup.includes(onlineUserId)&&Date.parse(r.expires_at)>Date.now()+kingClockOffset);}
async function kingRpc(action,args={}){
 const {client}=await cloudUser();
 const {data,error}=await client.rpc('ruefner_kot_session_action',{p_action:action,...args});
 if(error)throw Error(error.message||'Turnier konnte nicht aktualisiert werden.');
 return data;
}
function kingApply(row,token=kingControlToken){
 if(!row?.tournament_id)throw Error('Kein gültiger Turnierstand empfangen.');
 kingControlToken=token;
 const lineup=row.lineup.map(plLocalId);
 kot={tournamentId:row.tournament_id,version:row.version,current:row.status==='finished'?null:lineup.slice(0,2),queue:row.status==='finished'?[]:lineup.slice(2),lineup,participants:row.participants.map(plLocalId),results:row.results||[],champion:row.champion?plLocalId(row.champion):null,streak:row.streak,matches:row.round_count,winner:row.status==='finished'?plLocalId(row.champion):null,winIds:row.win_ids||[],expiresAt:row.expires_at,status:row.status};
}
function kingArgs(extra={}){return {p_tournament_id:kot.tournamentId,p_token:kingControlToken,p_version:kot.version,...extra};}
async function loadKingOpen(){
 if(!onlineUserId||kingOpenLoading)return;
 kingOpenLoading=true;kingOpenError='';
 if(view==='king'&&!kot)render();
 try{kingOpenRows=await kingRpc('list')||[];kingClockOffset=kingOpenRows[0]?.server_now?Date.parse(kingOpenRows[0].server_now)-Date.now():0;kingOpenLoaded=true;}
 catch(e){kingOpenRows=[];kingOpenLoaded=false;kingOpenError=e.message;}
 finally{kingOpenLoading=false;if(view==='king'&&!kot)render();}
}
function kingOpenMarkup(){
 const rows=kingActiveRows();
 if(kingOpenError)return `<div class="panel"><p class="notice">${esc(kingOpenError)}</p>${btn('Erneut versuchen','loadKingOpen()','secondary')}</div>`;
 if(kingOpenLoading&&!kingOpenLoaded)return '<p class="muted">Turniere werden geladen …</p>';
 return rows.map(row=>`<div class="panel"><h3>👑 Laufendes Turnier</h3><p>${row.lineup.map(x=>esc(kingName(x))).join(' · ')}</p><p class="muted">${row.round_count} ${row.round_count===1?'Spiel':'Spiele'} · Fortsetzbar bis ${esc(new Date(row.expires_at).toLocaleTimeString('de-CH',{hour:'2-digit',minute:'2-digit'}))} Uhr</p>${btn('▶ Turnier fortsetzen', "kingResume('"+row.tournament_id+"')")}</div>`).join('');
}
async function kingCreate(){
 if(!onlineUserId||kot||match||pendingStart||kingBusy)return;
 const ids=[...document.querySelectorAll('.kot-player-select')].map(x=>x.value);
 if(ids.length<3)return showAppAlert('Mindestens drei registrierte Spieler auswählen.');
 if(new Set(ids).size!==ids.length)return showAppAlert('Jeder Spieler darf nur einmal ausgewählt werden. Bitte unterschiedliche Spieler wählen.');
 const players=ids.map(cloudId);
 if(players.some(x=>!x))return showAppAlert('Bitte die Online-Spielerliste aktualisieren.');
 kingBusy=true;render();
 const token=crypto.randomUUID(),tournamentId=crypto.randomUUID();
 try{const row=await kingRpc('create',{p_tournament_id:tournamentId,p_token:token,p_players:players});if(view!=='king')return;kingApply(row,token);}
 catch(e){showAppAlert(e.message);return;}
 finally{kingBusy=false;if(view==='king')render();}
 if(view==='king'&&kot)await kingStart();
}
async function kingResume(tournamentId){
 if(!onlineUserId||kot||match||kingBusy)return;
 const row=kingActiveRows().find(r=>r.tournament_id===tournamentId);if(!row)return loadKingOpen();
 if(!onlineDirectoryLoaded){await loadOnlinePlayers();if(!onlineDirectoryLoaded)return showAppAlert('Die Spieler konnten nicht geladen werden. Bitte erneut versuchen.');}
 const token=crypto.randomUUID();
 kingBusy=true;render();
 try{const next=await kingRpc('claim',{p_tournament_id:tournamentId,p_token:token,p_version:row.version});if(view==='king'){kingApply(next,token);ui.kingManage=false;}}
 catch(e){showAppAlert(e.message);loadKingOpen();}
 finally{kingBusy=false;if(view==='king')render();}
}
function kingBetweenControls(){return `<div class="row" style="margin:12px 0;flex-wrap:wrap">${btn('👥 Spieler verwalten','kingToggleManagement()','secondary')}${btn('⏸ Turnier pausieren','kingPause()','secondary')}${btn('Durchgang abbrechen','kingAbort()','danger')}</div>`;}
function kingToggleManagement(){if(!kot||kot.winner||match||kingBusy)return;ui.kingManage=!ui.kingManage;render();}
function kingManagementMarkup(){
 if(!kot||kot.winner||!ui.kingManage||match)return '';
 const available=kingAvailablePlayers().filter(p=>!kot.lineup.includes(p.id));
 const ranks=kot.participants.map(pid=>{const uid=plOnlineId(pid);return {pid,active:kot.lineup.includes(pid),wins:kot.results.filter(r=>r.winner===uid).length,losses:kot.results.filter(r=>[r.player_a,r.player_b].includes(uid)&&r.winner!==uid).length};}).sort((a,b)=>b.wins-a.wins||a.losses-b.losses);
 return `<div class="panel"><h3>Spieler verwalten</h3><p class="muted">Mindestens 3 aktive Spieler. Bisherige Ergebnisse bleiben erhalten.</p>${kot.lineup.map((pid,i)=>`<div class="row between" style="margin:8px 0"><span>${avatar(pid)} ${esc(name(pid))} <small class="muted">${i<2?'Am Tisch':'Warteschlange'}</small></span>${kot.lineup.length>3?btn('Entfernen','kingRemoveActive('+i+')','secondary'):''}</div>`).join('')}${available.length?`<div class="field"><label>Spieler hinzufügen</label><select id="king-new-player">${available.map(p=>`<option value="${esc(p.id)}">${esc(p.name)}</option>`).join('')}</select></div>${btn('＋ Hinzufügen','kingAddActive()','secondary')}`:''}<h3 style="margin-top:18px">Turnierstatistik</h3><div class="table-wrap"><table class="table"><thead><tr><th>Spieler</th><th>Siege</th><th>Niederlagen</th></tr></thead><tbody>${ranks.map(r=>`<tr><td>${esc(name(r.pid))}${r.active?'':' <small class="muted">Ausgeschieden</small>'}</td><td>${r.wins}</td><td>${r.losses}</td></tr>`).join('')}</tbody></table></div></div>`;
}
async function kingChange(action,extra={}){
 if(!kot||kot.winner||match||pendingStart||kingBusy)return false;
 const previous=kot,token=kingControlToken;
 kingBusy=true;render();
 try{
  const row=await kingRpc(action,kingArgs(extra));
  if(kot!==previous||kingControlToken!==token)return false;
  kingApply(row);
  if(row.status!=='active'||action==='remove'&&extra.p_player===onlineUserId){kingPause();return false;}
  return true;
 }catch(e){if(kot===previous)showAppAlert(e.message+'\nBei einem Gerätewechsel: bitte das Turnier neu öffnen und fortsetzen.');return false;}
 finally{kingBusy=false;render();}
}
function kingSkip(){if(kot?.queue.length)kingChange('skip');}
function kingAddActive(){
 const pid=document.getElementById('king-new-player')?.value,uid=cloudId(pid);
 if(uid)kingChange('add',{p_player:uid});
}
function kingRemoveActive(i){
 if(!kot||kot.lineup.length<=3||kingBusy||match)return;
 const pid=kot.lineup[i],uid=plOnlineId(pid);if(!uid)return;
 const current=kot.lineup[0]===pid&&kot.champion===pid;
 showAppConfirm(name(pid)+' aus dem Turnier entfernen? Bisherige Siege und Niederlagen bleiben gespeichert.'+(current?' Die laufende Siegesserie endet.':'')+(uid===onlineUserId?' Danach können nur die übrigen Teilnehmer fortsetzen.':''),()=>kingChange('remove',{p_player:uid}),{acceptText:'Entfernen',cancelText:'Abbrechen',cancelFirst:true});
}
async function kingStart(){
 if(!onlineUserId||!kot||kot.winner||!kot.current||match||pendingStart||cloudSaving||kingBusy)return;
 // Server prüft die Geräteübernahme, bevor ein weiteres Match begonnen wird.
 const originalView=view;
 if(!await kingChange('start')||!kot||view!==originalView)return;
 const [a,b]=kot.current;
 completedMatchSummary=null;ui={};
 beginMatch(a,b,'king',null,0,kot.matches===0?0:1);
}
async function kingCheckControl(){
 if(kingChecking||kingBusy||cloudSaving||!kot||match?.kind!=='king'||match.finished||view!=='game')return;
 const currentMatch=match,currentKot=kot,token=kingControlToken;
 kingChecking=true;
 try{await kingRpc('check',kingArgs());}
 catch(e){
  if(match!==currentMatch||kot!==currentKot||kingControlToken!==token||match.finished||cloudSaving)return;
  if(/anderes Handy|2 Stunden sind abgelaufen|Turnierstand hat sich geändert|Turnier nicht gefunden/.test(e.message)){
   match=null;liveStatsOpen=false;kot=null;kingControlToken=null;completedMatchSummary=null;
   go('home');showAppAlert(e.message+' Das nicht gespeicherte Einzelspiel wurde verworfen.');
  }
 }finally{kingChecking=false;}
}
function kingPause(){
 if(match)return;
 kot=null;kingControlToken=null;completedMatchSummary=null;go('home');
}
async function loadKotWinners(force=false){
 if(!onlineUserId)return;
 if(kotWinnersRequest)return kotWinnersRequest;
 if(kotWinnersLoaded&&!force)return;
 kotWinnersLoading=true;kotWinnersError='';
 kotWinnersRequest=(async()=>{try{
  const {client}=await cloudUser();const rows=[];
  for(let offset=0;;offset+=500){
   const {data,error}=await client.from('ruefner_kot_winners').select('tournament_id,winner,completed_at').order('completed_at',{ascending:false}).order('tournament_id',{ascending:true}).range(offset,offset+499);
   if(error)throw error;rows.push(...(data||[]));if((data||[]).length<500)break;
  }
  kotWinnersOnline=rows;kotWinnersLoaded=true;
 }catch(e){kotWinnersLoaded=false;kotWinnersError='King-Historie noch nicht verfügbar: '+(e.message||e);}
 finally{kotWinnersLoading=false;kotWinnersRequest=null;if(['kingArchive','stats','playerStats'].includes(view))render();}})();
 return kotWinnersRequest;
}
function kingAbort(){
 if(!kot||kot.winner||kingBusy||match)return;
 showAppConfirm('Durchgang endgültig abbrechen? Bereits gespeicherte Spiele bleiben in der Statistik. Das Turnier kann danach nicht mehr fortgesetzt werden.',()=>kingChange('abort'),{acceptText:'Endgültig abbrechen',cancelText:'Weiterspielen',cancelFirst:true});
}
function kingReset(){kot=null;kingControlToken=null;completedMatchSummary=null;kingOpenLoaded=false;loadKingOpen();render();}
function training(){return `<div class="section"><h2>🤖 Training</h2><p class="muted">Privat. Nur dein höchster besiegter Rüfner 3000 wird gespeichert.</p></div><div class="panel"><div class="field"><label>Schwierigkeit</label><select id="difficulty"><option value="0">Anfänger</option><option value="1">Amateur</option><option value="2">Fortgeschritten</option><option value="3">Profi</option><option value="4">Legende</option><option value="5">Unbesiegbar</option></select></div><div class="field"><label>Becher zusammenstellen</label><select id="trainingRerack"><option value="no">Ohne Zusammenstellen</option><option value="yes">Mit Zusammenstellen</option></select></div>${btn('Training starten','startTraining()')}</div>`}

// Online-Spielerverzeichnis (V2.2): Nur für angemeldete Benutzer.
// Spielstände bleiben in dieser Zwischenversion weiterhin lokal.
let onlineDirectoryLoading=false, onlineDirectoryLoaded=false, onlineDirectoryError='';
async function loadOnlinePlayers(){
 if(onlineDirectoryLoading)return;
 const cfg=window.RUEFNER_SUPABASE;
 if(!cfg?.url||!cfg?.publishableKey||cfg.publishableKey.includes('HIER_')){
  onlineDirectoryError='Online-Konfiguration fehlt.';render();return;
 }
 onlineDirectoryLoading=true;onlineDirectoryError='';render();
 try{
  const {createClient}=await import('https://esm.sh/@supabase/supabase-js@2.49.4');
  const client=createClient(cfg.url,cfg.publishableKey,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:false}});
  const {data:{user},error:authError}=await client.auth.getUser();
  if(authError||!user){
   onlineDirectoryError='Bitte zuerst unter 🔐 Online anmelden.';
   return;
  }
  const {data:profiles,error}=await client.from('player_profiles')
   .select('id,username,is_blocked,is_deleted,status,best_com_level,training_played').order('username');
  if(error)throw error;
  if(!Array.isArray(profiles))throw Error('Keine Spielerliste erhalten.');
  let changed=false;
  for(const p of profiles){
   if(!p.id||!p.username)continue;
   const existing=db.players.find(x=>x.onlineId===p.id)||db.players.find(x=>!x.onlineId&&x.name.toLocaleLowerCase('de')===p.username.toLocaleLowerCase('de')&&db.players.filter(y=>!y.onlineId&&y.name.toLocaleLowerCase('de')===p.username.toLocaleLowerCase('de')).length===1);
   if(existing){
    if(existing.onlineId!==p.id){existing.onlineId=p.id;changed=true;}
     if(existing.isDeleted!==!!p.is_deleted){existing.isDeleted=!!p.is_deleted;changed=true;}
     if(existing.isBlocked!==!!p.is_blocked){existing.isBlocked=!!p.is_blocked;changed=true;}
     if(existing.name!==p.username){existing.name=p.username;changed=true;}
     if(existing.status!==(p.status||'')){existing.status=p.status||'';changed=true;}
     existing.trainingPlayedCloud=p.training_played===true;existing.bestComCloud=p.best_com_level;
    if(existing.onlineId){const shared=cfg.url+'/storage/v1/object/public/player-avatars/'+existing.onlineId+'/avatar.jpg';if(!existing.photo||!existing.photo.startsWith(shared)){existing.photo=shared;changed=true;}}
   }else{
    db.players.push({id:'online-'+p.id,onlineId:p.id,name:p.username,status:p.status||'',trainingPlayedCloud:p.training_played===true,bestComCloud:p.best_com_level,photo:cfg.url+'/storage/v1/object/public/player-avatars/'+p.id+'/avatar.jpg',isDeleted:!!p.is_deleted,isBlocked:!!p.is_blocked});
    changed=true;
   }
   // Online-Rekord übernehmen, ohne einen höheren lokalen Rekord zu verlieren.
   // Nur der Besitzer darf seinen lokalen Rekord an Supabase übertragen.
   const current=db.players.find(x=>x.onlineId===p.id);
   if(current){
    const remote=Number.isInteger(p.best_com_level)&&p.best_com_level>=0&&p.best_com_level<=5?p.best_com_level:-1;
    const local=Number.isInteger(db.record[current.id])?db.record[current.id]:-1;
    const best=Math.max(remote,local);
    if(best>local){db.record[current.id]=best;changed=true;}
    if(p.id===user.id&&local>remote){
     // Eine eventuell noch nicht synchronisierte Bestleistung nachtragen.
     syncComRecord(local).catch(e=>console.warn('COM-Rekord-Synchronisierung:',e));
    }
   }
   // Auch alte lokale Profile gleichen Namens ausblenden; Spiele und Ligen bleiben gespeichert.
   for(const local of db.players){
    if(local.name.toLocaleLowerCase('de')===p.username.toLocaleLowerCase('de') && local.isDeleted!==!!p.is_deleted){
     local.isDeleted=!!p.is_deleted;changed=true;
    }
   }
  }
  // Avatar-Nachweis wird vom Server geprüft (keine erfundene Standard-URL).
  try{
   const {data:avatarFlags,error:avatarError}=await client.rpc('ruefner_avatar_flags');
   if(!avatarError&&Array.isArray(avatarFlags))for(const row of avatarFlags){
    const target=db.players.find(x=>x.onlineId===row.player_id);
    if(target)target.avatarCloudUploaded=row.has_avatar===true;
   }
  }catch(e){console.warn('Avatar-Status nicht verfügbar:',e);}
  if(changed)save();
  onlineDirectoryLoaded=true;
 }catch(e){
  onlineDirectoryError='Spielerliste konnte nicht geladen werden: '+(e.message||'Unbekannter Fehler');
 }finally{
  onlineDirectoryLoading=false;
  if(['friendship','profiles','profileDetail','stats','king','kingArchive'].includes(view))render();
 }
}
function reloadOnlinePlayers(){onlineDirectoryLoaded=false;loadOnlinePlayers();}
async function syncTrainingPlayed(){
 const {client}=await cloudUser();
 const {error}=await client.rpc('ruefner_mark_training_played');
 if(error)throw error;
 const p=db.players.find(p=>p.onlineId===onlineUserId);if(p){p.trainingPlayedCloud=true;save();}
}
async function syncComRecord(level){
 if(!Number.isInteger(level)||level<0||level>5)return;
 const {client}=await cloudUser();
 const {data,error}=await client.rpc('ruefner_save_best_com',{p_level:level});
 if(error)throw error;
 const p=db.players.find(p=>p.onlineId===onlineUserId);
 if(p){db.record[p.id]=Math.max(db.record[p.id]??-1,Number(data)??-1);save();}
}


// V2.6: Freundschaftsspiele online speichern und gemeinsame Statistik laden.
// Der öffentliche Supabase-Schlüssel kommt ausschliesslich aus online-config.js.
let cloudClient=null,cloudResults=[],cloudResultsLoading=false,cloudResultsLoaded=false;
let cloudResultsError='',cloudSaving=false;
async function getCloudClient(){
 if(cloudClient)return cloudClient;
 const cfg=window.RUEFNER_SUPABASE;
 if(!cfg?.url?.startsWith('https://')||!cfg?.publishableKey||cfg.publishableKey.includes('HIER_'))
  throw Error('Online-Konfiguration fehlt.');
 const {createClient}=await import('https://esm.sh/@supabase/supabase-js@2.49.4');
 cloudClient=createClient(cfg.url,cfg.publishableKey,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:false}});
 return cloudClient;
}
async function cloudUser(){
 const client=await getCloudClient();
 const {data:{user},error}=await client.auth.getUser();
 if(error||!user)throw Error('Bitte zuerst unter 🔐 Online anmelden.');
 return {client,user};
}
// PL online: read-only public season history for all authenticated users.
let plLoading=false,plLoaded=false,plError='',plSaving=false;
function plLocalId(uid){return db.players.find(p=>p.onlineId===uid&&!p.isDeleted)?.id||uid}
function plOnlineId(pid){return cloudId(pid)|| (typeof pid==='string'&&/^[0-9a-f]{8}-[0-9a-f-]{27,}$/i.test(pid)?pid:null)}
function plName(pid){const p=player(pid);if(p)return p.name;return 'Spieler'}
async function loadPlOnline(force=false){
 if(plLoading||plLoaded&&!force)return;
 plLoading=true;plError='';if(view==='league'||view==='stats')render();
 try{
  const {client}=await cloudUser();
  if(!onlineDirectoryLoaded)await loadOnlinePlayers();
  async function allPlRows(table,column,ascending){
   const rows=[];
   for(let offset=0;;offset+=500){
    const {data,error}=await client.from(table).select('*').order(column,{ascending}).order('id',{ascending:true}).range(offset,offset+499);
    if(error)throw error;rows.push(...(data||[]));if((data||[]).length<500)break;
   }
   return [...new Map(rows.map(row=>[row.id,row])).values()];
  }
  const [seasons,matches]=await Promise.all([
   allPlRows('ruefner_pl_seasons','created_at',false),
   allPlRows('ruefner_pl_matches','played_at',true)
  ]);
  // Only PL data is synchronized. Existing friendlies, stats, and profiles are untouched.
  const oldPL=new Set(db.leagues.filter(l=>l.online).flatMap(l=>l.games));
  db.games=db.games.filter(g=>!oldPL.has(g.id));
  db.leagues=db.leagues.filter(l=>!l.online);
  for(const row of seasons){
   db.leagues.push({id:row.id,title:row.title,participants:[row.player_1,row.player_2,row.player_3,row.player_4].map(plLocalId),created:row.created_at,games:[],closed:false,online:true,finalBestOf:row.final_best_of==null?null:Number(row.final_best_of),finalSeeds:Array.isArray(row.final_seed_order)?row.final_seed_order.map(plLocalId):null});
  }
  for(const row of matches){
   const l=db.leagues.find(l=>l.id===row.season_id);if(!l)continue;
   const g={id:row.id,date:row.played_at,a:plLocalId(row.player_a),b:plLocalId(row.player_b),winner:plLocalId(row.winner),kind:'league',forfait:row.side_a?.forfait===true||row.side_b?.forfait===true,ref:{league:row.season_id,night:row.night,stage:row.stage,...(row.night===16?{gameNo:Number(row.final_game_no||1),starter:row.final_starter?plLocalId(row.final_starter):null}:{})},sides:[row.side_a,row.side_b],displayDurationMs:row.side_a?.matchDurationMs??row.side_b?.matchDurationMs};
   db.games.push(g);l.games.push(g.id);
  }
  for(const l of db.leagues.filter(l=>l.online)){if(l.finalBestOf==null&&nightGames(l,16).length)l.finalBestOf=1;l.closed=!!champion(l)&&!!plFinalSeries(l,'third').winner;}
  plLoaded=true;
 }catch(e){plError=e.message||'Premier League konnte nicht geladen werden.';plLoaded=false;}
 finally{plLoading=false;if(['league','stats','playerStats','profiles','profileDetail','plPlayerDetail'].includes(view))render()}
}
async function createPlOnline(){
 if(plSaving)return;
 const participants=[0,1,2,3].map(i=>document.getElementById('slot'+i)?.value);
 if(participants.some(x=>!x)||new Set(participants).size!==4)return showAppAlert('Vier unterschiedliche Spieler auswählen.');
 const ids=participants.map(plOnlineId);
 if(ids.some(x=>!x))return showAppAlert('Alle vier Spieler benötigen ein Online-Konto.');
 const title=document.getElementById('seasonName')?.value.trim()||'Premier League';
 plSaving=true;
 try{const {client}=await cloudUser();const {error}=await client.rpc('ruefner_pl_create_season',{p_title:title,p_players:ids});if(error)throw error;plLoaded=false;await loadPlOnline(true);go('league');}
 catch(e){showAppAlert('Saison konnte nicht erstellt werden: '+(e.message||e));}
 finally{plSaving=false;}
}
async function savePlOnline(g){
 const {client,user}=await cloudUser();
 const l=db.leagues.find(l=>l.id===g.ref?.league);
 if(!l?.online)throw Error('Keine Online-Saison. Bitte Premier League neu laden.');
 if(!l.participants.some(p=>plOnlineId(p)===user.id))throw Error('Nur Saisonspieler dürfen Resultate speichern.');
 // RPC validates canonical player ordering; the red starter may have been the second player.
 const pairs=g.ref.night<=15?(g.ref.stage==='semi1'||g.ref.stage==='semi2'?plPairs(l,g.ref.night)[g.ref.stage==='semi1'?0:1]:[plGame(l,g.ref.night,'semi1').winner,plGame(l,g.ref.night,'semi2').winner]):plFinalPair(l,g.ref.stage);
 const idx=pairs.map(pid=>g.a===pid?0:1);
 const args={p_season:l.id,p_stage:g.ref.stage,p_a:plOnlineId(pairs[0]),p_b:plOnlineId(pairs[1]),p_winner:plOnlineId(g.winner),p_side_a:g.sides[idx[0]],p_side_b:g.sides[idx[1]]};
 const bo3=g.ref.night===16&&l.finalBestOf===3;
 if(g.ref.night===16&&l.finalBestOf==null)throw Error('Bitte zuerst das Finalabend-Update der Datenbank installieren.');
 const {data,error}=await client.rpc(bo3?'ruefner_pl_record_final_match':'ruefner_pl_record_match',bo3?{...args,p_game_no:g.ref.gameNo,p_starter:plOnlineId(g.ref.starter),p_client_match_id:g.id}:{...args,p_night:g.ref.night});
 if(error)throw error;
 if(match?.id===g.id){match.plOnlineSaved=true;if(bo3)match.plFinalReceipt=data;}
 plLoaded=false;await loadPlOnline(true);
 if(!plLoaded)throw Error('Ergebnis gespeichert, aber Aktualisierung fehlgeschlagen. Bitte erneut auf Ergebnis abschliessen tippen.');
}
function refreshPlOnline(){plLoaded=false;loadPlOnline(true)}
function cloudId(localId){
 const p=player(localId);
 return p?.onlineId||null;
}
async function loadCloudResults(force=false){
 if(cloudResultsLoading||cloudResultsLoaded&&!force)return;
 cloudResultsLoading=true;cloudResultsError='';
 if(view==='stats')render();
 try{
  const {client}=await cloudUser();
  const rows=[];
  for(let offset=0;;offset+=500){
   const {data,error}=await client.from('ruefner_match_results')
    .select('client_match_id,player_a,player_b,winner,side_a,side_b,played_at')
    .order('played_at',{ascending:false}).order('id',{ascending:false}).range(offset,offset+499);
   if(error)throw error;rows.push(...(data||[]));if((data||[]).length<500)break;
  }
  cloudResults=[...new Map(rows.map(row=>[row.client_match_id,row])).values()];
  cloudResultsLoaded=true;
 }catch(e){cloudResultsError=e.message||'Online-Ergebnisse konnten nicht geladen werden.';}
 finally{cloudResultsLoading=false;if(view==='stats'||view==='playerStats')render();}
}
function refreshCloudResults(){cloudResultsLoaded=false;loadCloudResults(true);}
// V2.8: Rollierende Statistikzeiträume. 'Letztes Jahr' bedeutet 365 Tage.
let statsPeriod='365';
function inStatsPeriod(date){
 if(statsPeriod==='all')return true;
 const t=Date.parse(date);
 if(!Number.isFinite(t))return false;
 const age=Date.now()-t;
 return age>=0&&age<=Number(statsPeriod)*86400000;
}
function periodControls(){return `<div class="panel"><div class="row">${[['30','🔥 Letzte 30 Tage'],['365','📅 Letztes Jahr'],['all','🏆 Gesamt']].map(([value,label])=>btn(label,`setStatsPeriod('${value}')`,statsPeriod===value?'':'secondary')).join('')}</div></div>`;}
function setStatsPeriod(value){if(!['30','365','all'].includes(value))return;statsPeriod=value;render();}
function allOnlineStatResults(){
 const pl=db.games.filter(g=>g.kind==='league'&&!g.forfait&&db.leagues.some(l=>l.online&&l.id===g.ref?.league))
  .map(g=>({client_match_id:g.id,player_a:plOnlineId(g.a),player_b:plOnlineId(g.b),winner:plOnlineId(g.winner),
    side_a:g.sides[0],side_b:g.sides[1],played_at:g.date,kind:'league',ref:g.ref}));
 const seen=new Set(cloudResults.map(g=>g.client_match_id).filter(Boolean));
 return [...cloudResults,...pl.filter(g=>!seen.has(g.client_match_id))];
}
function cloudStatsTable(){
 if(onlineUserId&&!kotWinnersLoaded&&!kotWinnersLoading&&!kotWinnersError)setTimeout(loadKotWinners,0);
 if(!onlineDirectoryLoaded&&!onlineDirectoryLoading&&!onlineDirectoryError)setTimeout(loadOnlinePlayers,0);
 if(!cloudResultsLoaded&&!cloudResultsLoading&&!cloudResultsError)setTimeout(loadCloudResults,0);
 if(!plLoaded&&!plLoading&&!plError)setTimeout(()=>loadPlOnline(),0);
 const periodResults=allOnlineStatResults().filter(g=>inStatsPeriod(g.played_at));
  const status=cloudResultsLoading?'Online-Statistik wird geladen …':cloudResultsError;
 const players=db.players.filter(p=>p.onlineId&&!p.isDeleted);
 const rows=players.map(p=>{
  const gs=periodResults.filter(g=>g.player_a===p.onlineId||g.player_b===p.onlineId);
  let wins=0,bombs=0,shots=0,hits=0,combos=0,diff=0;
  for(const g of gs){
   const isA=g.player_a===p.onlineId,s=isA?g.side_a:g.side_b,opp=isA?g.side_b:g.side_a;
   wins+=g.winner===p.onlineId?1:0;
   bombs+=Number(s?.bombs)||0;shots+=Number(s?.shots)||0;
   hits+=Number(s?.hits)||0;combos+=Number(s?.combos)||0;
   diff+=(Number(s?.remaining)||0)-(Number(opp?.remaining)||0);
  }
  return {p,games:gs.length,wins,bombs,shots,hits,combos,diff};
 }).sort((a,b)=>b.wins-a.wins||b.diff-a.diff);
 return `<div class="section"><h2>📊 Spielerstatistik</h2></div><div class="panel">${status?`<p class="muted">${esc(status)}</p>`:''}${cloudResultsError?'<p class="muted">Bitte online anmelden.</p>':''}<div class="table-wrap"><table class="table compact-stats"><thead><tr><th>Spieler</th><th>Spiele</th><th>Siege</th><th>Quote</th></tr></thead><tbody>${rows.map(x=>`<tr><td><button class="stats-player-link" onclick="openPlayerStats('${x.p.onlineId}')">${avatar(x.p.id)}<span>${esc(x.p.name)}</span></button></td><td>${x.games}</td><td>${x.wins}</td><td>${formatPct(x.wins,x.games)}</td></tr>`).join('')}</tbody></table></div></div>`;
}
function openPlayerStats(onlineId){ui={playerStats:onlineId};window.history.pushState({ruefnerView:'playerStats',playerStatsId:onlineId},'','#playerStats');view='playerStats';render();}
function openStatsPhoto(pid){selectedProfileId=pid;openProfileZoom();}
function formatPct(n,d){return d?(100*n/d).toFixed(1)+' %':'–';}
function formatAvg(cups,turns){return turns>0?(cups/turns).toFixed(2):'–';}
// Auszeichnungen: alle Berechnungen nutzen dieselben gespeicherten Online-Spielergebnisse.
const ACHIEVEMENTS=[
 ['🎯','Scharfschütze','Mindestens 50 % Trefferquote in einem Spiel'],
 ['💣','Bombenleger','Mindestens 2 Bomben in einem Spiel'],
 ['🔥','Unaufhaltsam','5 Spiele hintereinander gewinnen'],
 ['🏆','Legende','Eine Premier-League-Saison gewinnen'],
 ['🧑‍🦯','Blindgänger','Beende ein Spiel mit weniger als 10 % Trefferquote.'],
 ['🧹','Whitewash','Gewinnen, ohne einen eigenen Becher zu verlieren'],
 ['🧟','Totgeglaubte leben länger','Gewinnen, nachdem der Gegner nur noch einen und du mindestens fünf Becher hattest'],
 ['🚀','Blitzkrieg','In maximal 5 eigenen Aufnahmen gewinnen'],
 ['🥶','Eiskalt','3 Spiele hintereinander ohne Bombe gewinnen'],
 ['🏓','Trickshot-Künstler','Mindestens 2 Trickshots in einem Spiel treffen'],
 ['👑','Titelverteidiger','2 Premier-League-Saisons hintereinander gewinnen'],
 ['💎','Perfektes Spiel','Gewinnen, bevor der Gegner werfen darf'],
 ['🧊','Kaltstart','Die ersten 8 Würfe verfehlen'],
 ['🦁','Comebackkönig','Nach 8 anfänglichen Fehlschüssen gewinnen'],
 ['🏝️','Island','Mindestens 2 erfolgreiche Islander in einem Spiel'],
 ['👖','Pants Down','Nach Pants Down 3 folgende eigene Aufnahmen ohne Treffer'],
 ['🍺','Durstiger','Mindestens 6 Becher in einer gegnerischen Aufnahme kassieren'],
 ['☢️','Nuklearschlag','Mindestens 6 gegnerische Becher in einer Aufnahme entfernen'],
 ['🍀','Pechvogel','Ein Eigentor verursachen'],
 ['☠️','Death Cup','Mit einem Death Cup gewinnen'],
 ['🎳','Finisher','Den letzten Becher beim ersten Finishversuch treffen'],
 ['🌿','Naturtalent','Gewinnen, ohne zusammenzustellen'],
 ['📸','Selbstdarsteller','Profilbild und Status hinterlegen'],
 ['🥇','Der erste Streich','Ein Spiel gewinnen'],
 ['🤖','Trainingsfleissig','Ein Training gegen Rüfner 3000 abschliessen'],
 ['⚡','Perfekter Start','Mindestens 5 Becher in der ersten eigenen Aufnahme entfernen'],
 ['🏁','Perfektes Ende','In der letzten Aufnahme mindestens 5 Becher entfernen und gewinnen'],
 ['🦾','Bezwinger des Unbesiegbaren','Rüfner 3000 auf Unbesiegbar besiegen'],
 ['🗡️','Doppelter Todesstoss','Triff die letzten 2 Becher mit deinen beiden Würfen.'],
 ['⚰️','Vierer-Todesstoss','Entferne die letzten 4 Becher mit einer Bombe.'],
 ['🪑','King of the Table','Drei Spiele hintereinander im King-of-the-Table-Modus gewinnen'],
 ['🔗','Kombinationskönig','Mindestens 2 echte Kombinationen in einem Spiel erzielen, auch in derselben Aufnahme. Trickshots zählen nicht.'],
 ['🦆','Gummiente','Verfehle 15 Würfe hintereinander.'],
 ['💀','Hinrichtung','Gewinne ein Spiel, während du selbst noch mindestens 8 Becher hast.'],
 ['🫠','Komplettversagen','Verliere 5 Spiele hintereinander.'],
 ['🪦','Grabstein','Verliere ein Spiel, ohne einen einzigen Becher zu treffen.'],
 ['🤡','Clown des Abends','Verliere 3 Spiele hintereinander mit jeweils unter 20 % Trefferquote.'],
 ['🚑','Intensivstation','Verliere ein Spiel nach mindestens 10 vergebenen Matchbällen.'],
 ['🪣','Eimerweise daneben','Verfehle mindestens 50 Würfe in einem Spiel.'],
 ['🔱','Island-König','Beende ein Match mit einem angesagten Islander, der die letzten zwei gegnerischen Becher entfernt.'],
 ['🥚','Eier aus Stahl','Triff einen angesagten Islander mit nur einem eigenen Becher im Freundschaftsspiel oder King of the Table.'],
 ['🥈','Eier aus Platin','Triff einen angesagten Islander mit nur einem eigenen Becher in der Premier League (ausser im grossen Saisonfinale).'],
 ['💎','Eier aus Titan','Triff einen angesagten Islander mit nur einem eigenen Becher im grossen Premier-League-Saisonfinale.'],
 ['🚜','Dampfwalze','Gewinne 3 Spiele hintereinander mit einem AVG von jeweils über 1.00.']
];
// Sammelkatalog: Becher-IDs der originalen 4-3-2-1-Aufstellung.
// Die Reihenfolge ist fest; nur ausdrücklich aufgeführte Varianten zählen.
const COLLECTION_FORMATIONS=[
 {id:'kleine-pyramide',name:'Kleine Pyramide',variants:[[0,1,2]]},
 {id:'grosse-pyramide',name:'Grosse Pyramide',variants:[[0,1,2,3,4,5]]},
 {id:'zelt',name:'Zelt',variants:[[0,1,2,3,5,6,9]]},
 {id:'muschi',name:'Muschi',variants:[[0,1,2,4]]},
 {id:'ballon',name:'Ballon',variants:[[0,1,2,4,7],[0,1,2,4,8]]},
 {id:'fisch',name:'Fisch',variants:[[0,1,2,4,7,8]]},
 {id:'rad',name:'Rad',variants:[[1,2,3,5,7,8]]},
 {id:'ball',name:'Ball',variants:[[1,2,3,4,5,7,8]]},
 {id:'pac-man',name:'Pac-Man',variants:[[1,2,3,7,8],[1,2,5,7,8]]},
 {id:'fidget-spinner',name:'Fidget Spinner',variants:[[2,3,4,8],[1,4,5,7]]},
 {id:'mercedes',name:'Mercedes',variants:[[0,4,6,9]]},
 {id:'bumerang',name:'Bumerang',variants:[[0,1,4,5,6,7,9],[0,2,3,4,6,8,9]]},
 {id:'blitz',name:'Blitz',variants:[[0,1,4,7],[0,2,4,8]]},
 {id:'mauer',name:'Mauer',variants:[[6,7,8,9]]},
 {id:'double-line',name:'Double Line',variants:[[1,2,6,7,8,9]]},
 {id:'ufo',name:'UFO',variants:[[3,4,5,6,7,8,9]]},
 {id:'schale',name:'Schale',variants:[[3,5,7,8]]},
 {id:'grosser-wagen',name:'Grosser Wagen',variants:[[3,4,6,8,9],[4,5,6,7,9]]},
 {id:'triple-pair',name:'Triple Pair',variants:[[0,1,5,6,7,9],[0,2,3,6,8,9]]},
 {id:'triforce',name:'Triforce',variants:[[0,6,9]]},
 {id:'sanduhr',name:'Sanduhr',variants:[[1,2,4,7,8]]},
 {id:'tannenbaum',name:'Tannenbaum',variants:[[0,1,2,3,4,5,7,8]]},
 {id:'krone',name:'Krone',variants:[[0,3,5,6,7,8,9]]},
 {id:'alien',name:'Alien',variants:[[0,3,5,7,8]]},
 {id:'tomahawk',name:'Tomahawk',variants:[[0,1,2,3,6],[0,1,2,5,9]]},
 {id:'gespreizte-beine',name:'Gespreizte Beine',variants:[[1,2,4,6,9]]},
 {id:'eier',name:'Eier',variants:[[6,9]]},
 {id:'pimmel',name:'Pimmel',variants:[[0,1,4,7,8],[0,2,4,7,8]]},
 {id:'bh',name:'BH',variants:[[3,5,6,7,8,9]]},
 {id:'tanga',name:'Tanga',variants:[[3,4,5,7,8]]},
 {id:'analplug',name:'Analplug',variants:[[0,1,2,4,6,7,8,9]]},
 {id:'stinkefinger',name:'Stinkefinger',variants:[[0,1,4,6,7,8,9],[0,2,4,6,7,8,9]]}
];
const formationMask=cups=>cups.reduce((mask,c)=>mask|(1<<c),0);
const COLLECTION_BY_MASK=new Map(COLLECTION_FORMATIONS.flatMap(f=>f.variants.map(v=>[formationMask(v),f.id])));
const COLLECTION_IDS=new Set(COLLECTION_FORMATIONS.map(f=>f.id));
function recordProjectedFormation(target){
 // Nur aktive, wertbare Spiele und die Originalaufstellung.
 if(view!=='game'||!match||!['friendly','league','king'].includes(match.kind)||cloudSaving||match.kingOnlineSaved||match.plOnlineSaved)return;
 const board=match.sides[target];
 if(board.reracked||!board.cups.length)return;
 // Bei einer Bombe können einzelne Becher zur Auswahl bereits fehlen.
 // Diese künstlichen Zwischenzustände zählen nicht; erst das Endergebnis.
 if(match.pending?.side===target)return;
 // Ein getroffener Becher bleibt bis zur Auflösung anklickbar (Bombe,
 // Kombination, Island), zählt aber für die Sammlung bereits als entfernt.
 const hitCups=new Set(match.round.filter(q=>q.side===target&&q.cup!==undefined).map(q=>q.cup));
 const remaining=board.cups.filter(c=>!hitCups.has(c));
 const id=COLLECTION_BY_MASK.get(formationMask(remaining));
 if(!id)return;
 const attacker=match.sides[1-target];
 const reached=attacker.achievementFormations||(attacker.achievementFormations=[]);
 if(!reached.includes(id))reached.push(id);
}
function recordVisibleFormations(){
 if(!match)return;
 for(let target=0;target<2;target++)recordProjectedFormation(target);
}
function collectedFormations(pid){
 const earned=new Set();
 for(const g of allOnlineStatResults()){
  const side=g.player_a===pid?g.side_a:g.player_b===pid?g.side_b:null;
  if(!side||side.forfait||!Array.isArray(side.achievementFormations))continue;
  for(const id of side.achievementFormations)if(COLLECTION_IDS.has(id))earned.add(id);
 }
 return earned;
}
const COLLECTION_DOTS=[[60,15],[45,39],[75,39],[30,63],[60,63],[90,63],[15,87],[45,87],[75,87],[105,87]];
function collectionDiagram(variant,earned){
 const positions=new Set(variant);
 return `<svg viewBox="0 0 120 108" aria-hidden="true" class="collection-diagram">${COLLECTION_DOTS.map(([x,y],i)=>`<circle cx="${x}" cy="${y}" r="10" class="${positions.has(i)?(earned?'collection-cup earned':'collection-cup locked'):'collection-cup empty'}"/>`).join('')}</svg>`;
}
function formationCollectionMarkup(pid){
 const earned=collectedFormations(pid);
 // Stable grouping: first earned, then locked; original catalog order in both.
 const sorted=[...COLLECTION_FORMATIONS.filter(f=>earned.has(f.id)),...COLLECTION_FORMATIONS.filter(f=>!earned.has(f.id))];
 return `<section class="panel collection-panel"><h3 class="collection-title">🔴 Formationen · ${earned.size}/${COLLECTION_FORMATIONS.length}</h3>
 <div class="collection-grid">${sorted.map(f=>`<button type="button" class="collection-tile ${earned.has(f.id)?'unlocked':'locked'}" aria-label="${esc(f.name)} · ${earned.has(f.id)?'freigeschaltet':'gesperrt'}" title="${esc(f.name)}" onclick="showFormationDetail('${f.id}')">${collectionDiagram(f.variants[0],earned.has(f.id))}</button>`).join('')}</div>
 ${cloudResultsLoading||plLoading?'<p class="muted">Formationen werden geladen …</p>':cloudResultsError||plError?'<p class="muted">Die Online-Historie konnte nicht vollständig geladen werden.</p>':''}
 </section>`;
}
function showFormationDetail(id){
 if(!COLLECTION_IDS.has(id)||view!=='playerStats')return;
 appDialog={type:'formation',formationId:id,playerId:ui.playerStats};
 render();
}
function formationDetailMarkup(){
 const f=COLLECTION_FORMATIONS.find(x=>x.id===appDialog.formationId);
 if(!f)return '';
 const earned=collectedFormations(appDialog.playerId).has(f.id);
 return `<div class="app-dialog-backdrop" role="dialog" aria-modal="true" aria-label="${esc(f.name)}"><div class="app-dialog-card collection-dialog">
 <h2>${esc(f.name)}</h2><p>${earned?'✅ Freigeschaltet':'🔒 Noch nicht freigeschaltet'} · ${f.variants.length} ${f.variants.length===1?'Variante':'Varianten'}</p>
 <div class="collection-variants ${f.variants.length===1?'single':''}">${f.variants.map(v=>`<div>${collectionDiagram(v,earned)}</div>`).join('')}</div>
 <p>Nur die dargestellten Becher müssen vor dem Zusammenstellen übrig bleiben.</p>
 <div class="app-dialog-buttons">${btn('Schliessen','closeAppDialog()','secondary')}</div></div></div>`;
}
// Dampfwalze uses the same AVG as the saved match statistics: removed opponent cups / own turns.
function dampfwalzeEarned(pid,records){
 let streak=0;
 for(const g of records){
  const isA=g.player_a===pid,s=isA?g.side_a:g.side_b,o=isA?g.side_b:g.side_a;
  // Forfaits and training do not count as played statistical matches.
  if(g.kind==='training'||g.forfait||s?.forfait||o?.forfait)continue;
  // Legacy games without enough detail cannot establish a qualifying AVG.
  const turns=s?.turns,remaining=Number(o?.remaining);
  const valid=Number.isFinite(turns)&&turns>0&&o?.remaining!=null&&Number.isFinite(remaining)&&remaining>=0&&remaining<=10;
  const avg=valid?(10-remaining)/turns:0;
  streak=g.winner===pid&&avg>1?streak+1:0;
  if(streak>=3)return true;
 }
 return false;
}
function achievementRowsFor(pid){
 const p=db.players.find(p=>p.onlineId===pid),records=allOnlineStatResults()
  .filter(g=>g.player_a===pid||g.player_b===pid)
  .sort((a,b)=>new Date(a.played_at)-new Date(b.played_at));
 const got=new Set();if(kotWinnersOnline.some(w=>w.winner===pid))got.add(30);let streak=0,coldStreak=0,lossStreak=0,clownStreak=0;
 for(const g of records){
  const isA=g.player_a===pid,s=isA?g.side_a:g.side_b,o=isA?g.side_b:g.side_a;
  if(!s||!o)continue;
  const win=g.winner===pid,shots=Number(s.shots)||0,hits=Number(s.hits)||0;
  const add=(n,ok)=>{if(ok)got.add(n)};
  add(0,win&&shots>0&&hits/shots>=.5);
  add(1,Number(s.bombs)>=2);
  add(4,shots>0&&hits/shots<.1);
  add(5,win&&Number(s.remaining)===10);
  add(6,win&&s.achievementComeback===true);
  add(7,win&&Number(s.turns)>0&&Number(s.turns)<=5);
  add(9,Number(s.trickHits)>=2);
  add(11,win&&Number(o.shots)===0&&o.shots!=null);
  add(12,s.achievementColdStart===true);
  add(13,win&&s.achievementColdStart===true);
  add(14,Number(s.islandHits)>=2);
  add(15,s.achievementPantsAward===true);
  add(16,s.achievementReceivedSix===true);
  add(17,s.achievementSix===true);
  add(18,s.achievementOwnGoal===true);
  add(19,win&&(s.achievementDeathCup===true||Number(s.deathCupFinishes)>0));
  add(20,win&&Number(s.finishAttempts)===1&&Number(s.finishHits)===1);
  add(21,win&&(s.reracked===false||g.kind==='league'||db.games.some(x=>x.id===g.client_match_id&&x.kind==='league')));
  add(23,win);
  add(25,Number(s.achievementFirstTurn)>=5);
  add(26,win&&Number(s.achievementLastTurn)>=5);
  add(28,win&&s.achievementComboFinish===true);
  add(29,win&&s.achievementFourFinish===true);
  // Bereits gespeicherte Kombinationen werden auch rückwirkend ausgewertet.
  // Die Spiellogik zählt nur zwei Treffer auf unterschiedliche Becher als Kombination.
  add(31,Number(s.combos)>=2);
  add(32,s.achievementMissStreak15===true);
  add(33,win&&Number(s.remaining)>=8);
  add(35,!win&&hits===0&&shots>0);
  add(37,!win&&Number(s.achievementMissedMatchballs)>=10);
  add(38,shots-hits>=50);
  add(39,win&&Number(s.islandFinishes)>0);
  // mode-exclusive: the same hit never unlocks multiple tiers.
  if(s.achievementEggsOfSteel===true&&!s.forfait&&!o.forfait){
   const seasonFinal=g.kind==='league'&&g.ref?.night===16&&g.ref?.stage==='final16';
   if(g.kind==='league')add(seasonFinal?42:41,true);
   else if(!g.kind||g.kind==='friendly'||g.kind==='king')add(40,true);
  }
  lossStreak=!win?lossStreak+1:0;if(lossStreak>=5)got.add(34);
  clownStreak=!win&&shots>0&&hits/shots<.2?clownStreak+1:0;if(clownStreak>=3)got.add(36);
  streak=win?streak+1:0;if(streak>=5)got.add(2);
  coldStreak=win&&Number(s.bombs)===0?coldStreak+1:0;if(coldStreak>=3)got.add(8);
 }
 const leagues=db.leagues.filter(l=>l.online&&champion(l)&&plOnlineId(champion(l))===pid).sort((a,b)=>new Date(a.created)-new Date(b.created));
 if(leagues.length)got.add(3);
 // Titelverteidigung nur bei unmittelbar aufeinanderfolgenden Saisons.
 const allSeasons=db.leagues.filter(l=>l.online&&champion(l)).sort((a,b)=>new Date(a.created)-new Date(b.created));
 for(let i=1;i<allSeasons.length;i++)if(plOnlineId(champion(allSeasons[i]))===pid&&plOnlineId(champion(allSeasons[i-1]))===pid)got.add(10);
 // Avatar-Datei kann ohne tatsächlichen Upload eine Standard-URL sein.
 if(p?.status?.trim()&&(p?.avatarCloudUploaded===true||p?.photoUploaded===true&&p?.onlineId===onlineUserId))got.add(22);
 const training=p&&db.trainingAchievements?.[p.id];
 if(training?.played||p?.trainingPlayedCloud===true)got.add(24);
 if(training?.unbeatable||p&&Number(db.record?.[p.id])===5||p?.bestComCloud===5)got.add(27);
 if(dampfwalzeEarned(pid,records))got.add(43);
 return [...got].sort((a,b)=>a-b);
}
function achievementMarkup(pid){
 const earned=achievementRowsFor(pid);
 return `<div class="panel achievement-panel"><style>.achievement-icons{display:flex;flex-wrap:wrap;gap:9px;margin-top:12px}.achievement-icon{font-size:27px;min-width:49px;min-height:49px;border-radius:12px;background:#172d35;border:1px solid #386574;cursor:pointer}</style><h3>🏅 Auszeichnungen · ${earned.length}/${ACHIEVEMENTS.length}</h3>${earned.length?`<div class="achievement-icons">${earned.map(i=>`<button type="button" class="achievement-icon" onclick="showAchievement(${i})" aria-label="${esc(ACHIEVEMENTS[i][1])}">${ACHIEVEMENTS[i][0]}</button>`).join('')}</div>`:'<p class="muted">Noch keine Auszeichnungen freigeschaltet.</p>'}</div>`;
}
function showAchievement(i){const a=ACHIEVEMENTS[i];if(a)showAppAlert(`${a[0]} ${a[1]}\n\n${a[2]}`)}

function playerStats(){
 if(!cloudResultsLoaded&&!cloudResultsLoading&&!cloudResultsError)setTimeout(loadCloudResults,0);
 if(!plLoaded&&!plLoading&&!plError)setTimeout(loadPlOnline,0);
 if(onlineUserId&&!kotWinnersLoaded&&!kotWinnersLoading&&!kotWinnersError)setTimeout(loadKotWinners,0);
 const pid=ui.playerStats,p=db.players.find(p=>p.onlineId===pid);
 if(!p||p.isDeleted)return `<div class="notice">Spieler nicht gefunden.</div>${btn('← Zurück',"go('stats')")}`;
 const allGs=allOnlineStatResults().filter(g=>g.player_a===pid||g.player_b===pid);
 const gs=allGs.filter(g=>inStatsPeriod(g.played_at));
 let shots=0,hits=0,trickAttempts=0,trickHits=0,islandAttempts=0,islandHits=0,finishAttempts=0,finishHits=0,normalFinishes=0,comboFinishes=0,bombFinishes=0,deathCupFinishes=0,islandFinishes=0,bombs=0,combos=0,turns=0,cups=0;
 let bestWin=null,bestLoss=null,complete=0;
 for(const g of allGs){
   const isA=g.player_a===pid,s=isA?g.side_a:g.side_b,opp=isA?g.side_b:g.side_a;
   const inPeriod=inStatsPeriod(g.played_at);
   if(inPeriod){shots+=Number(s?.shots)||0;hits+=Number(s?.hits)||0;}
   if(inPeriod){bombs+=Number(s?.bombs)||0;combos+=Number(s?.combos)||0;islandAttempts+=Number(s?.islandAttempts)||0;islandHits+=Number(s?.islandHits)||0;}
   const fields=['trickAttempts','trickHits','finishAttempts','finishHits','normalFinishes','comboFinishes','bombFinishes','deathCupFinishes','islandFinishes'];
   if(inPeriod)for(const k of fields)if(s?.[k]!=null&&Number.isFinite(Number(s[k])))evalStat(k,Number(s[k]));
  function evalStat(k,v){switch(k){case 'trickAttempts':trickAttempts+=v;break;case 'trickHits':trickHits+=v;break;case 'finishAttempts':finishAttempts+=v;break;case 'finishHits':finishHits+=v;break;case 'normalFinishes':normalFinishes+=v;break;case 'comboFinishes':comboFinishes+=v;break;case 'bombFinishes':bombFinishes+=v;break;case 'deathCupFinishes':deathCupFinishes+=v;break;case 'islandFinishes':islandFinishes+=v;break;}}
  if(typeof s?.turns==='number'&&s.turns>0){
   const c=10-(Number(opp?.remaining)||0),t=s.turns,avg=c/t;
    if(inPeriod){cups+=c;turns+=t;complete++;}
   const rec={avg,opponent:(db.players.find(p=>p.onlineId===(isA?g.player_b:g.player_a))?.name||'Unbekannt'),date:g.played_at};
   if(g.winner===pid){if(!bestWin||avg>bestWin.avg)bestWin=rec;}
   else if(!bestLoss||avg>bestLoss.avg)bestLoss=rec;
  }
 }
 const row=(label,value)=>`<tr><td>${esc(label)}</td><td><strong>${esc(value)}</strong></td></tr>`;
 const card=(title,body,opened=false)=>`<details class="panel" ${opened?'open':''}><summary><strong>${title}</strong></summary><div class="table-wrap"><table class="table"><tbody>${body}</tbody></table></div></details>`;
 const rec=r=>r?`${r.avg.toFixed(2)} · gegen ${esc(r.opponent)} · ${new Date(r.date).toLocaleDateString('de-CH')}`:'–';
 const wins=gs.filter(g=>g.winner===pid).length;
 const versus=onlineUserId&&onlineUserId!==pid?gs.filter(g=>(g.player_a===onlineUserId&&g.player_b===pid)||(g.player_b===onlineUserId&&g.player_a===pid)):[];
 const myWins=versus.filter(g=>g.winner===onlineUserId).length;
 const duel=onlineUserId&&onlineUserId!==pid?card('⚔️ Direktvergleich · Du gegen '+esc(p.name),row('Spiele gegeneinander',versus.length)+row('Deine Siege',myWins)+row('Deine Niederlagen',versus.length-myWins)+row('Deine Siegquote',formatPct(myWins,versus.length)),true):'';
 return `<div class="stats-back-row">${btn('← Zur Statistik',"go('stats')",'secondary')}</div>${periodControls()}<div class="section player-stats-intro"><h2 class="player-stats-heading"><button class="stats-avatar-zoom" onclick="openStatsPhoto('${p.id}')" aria-label="Profilbild vergrössern">${avatar(p.id)}</button><span>${esc(p.name)}</span></h2>${p.status?`<p class="player-stats-status">${esc(p.status)}</p>`:''}</div>`+duel+
 card('🏆 Average',row('Gesamt-AVG',formatAvg(cups,turns))+row('Höchster Winning-AVG',rec(bestWin))+row('Höchster Losing-AVG',rec(bestLoss)),true)+
 card('🎯 Wurfstatistik',row('Geworfene Bälle',shots)+row('Treffer',hits)+row('Trefferquote',formatPct(hits,shots))+row('Trickshot-Versuche',trickAttempts||complete?trickAttempts:'–')+row('Trickshot-Trefferquote',formatPct(trickHits,trickAttempts)))+
 card('🏁 Finishstatistik',row('Finishversuche',finishAttempts||complete?finishAttempts:'–')+row('Erfolgreiche Finishes',finishHits||complete?finishHits:'–')+row('Finishquote',formatPct(finishHits,finishAttempts))+row('Normale Finishes',normalFinishes||complete?normalFinishes:'–')+row('Kombifinishes',comboFinishes||complete?comboFinishes:'–')+row('Bombenfinishes',bombFinishes||complete?bombFinishes:'–')+row('Death-Cup-Finishes',deathCupFinishes||complete?deathCupFinishes:'–')+row('Island-Finishes',islandFinishes||complete?islandFinishes:'–'))+
 card('💣 Spezialstatistik',row('Bomben',bombs)+row('Kombinationen',combos)+row('Island-Versuche',islandAttempts)+row('Island-Treffer',islandHits)+row('Island-Trefferquote',formatPct(islandHits,islandAttempts))+row('Becherdifferenz',(()=>{const d=gs.reduce((v,g)=>{const a=g.player_a===pid,s=a?g.side_a:g.side_b,o=a?g.side_b:g.side_a;return v+(Number(s?.remaining)||0)-(Number(o?.remaining)||0)},0);return (d>0?'+':'')+d})()))+
 (complete<gs.length?`<p class="muted">Hinweis: Average und neue Detailwerte sind nur für die ${complete} Spiele ab V2.7 verfügbar. Ältere Ergebnisse bleiben erhalten.</p>`:'')+achievementMarkup(pid)+formationCollectionMarkup(pid);
}
async function saveFriendlyOnline(g){
 const a=cloudId(g.a),b=cloudId(g.b),winner=cloudId(g.winner);
 if(!a||!b||!winner)throw Error('Beide Spieler müssen registrierte Online-Profile sein. Bitte Spielerauswahl aktualisieren.');
 const {client,user}=await cloudUser();
 if(g.kind==='king'){
  if(!kot?.tournamentId||!kot.current||kot.current[0]!==g.a||kot.current[1]!==g.b)throw Error('King-Turnierstatus fehlt oder Teilnehmer stimmen nicht überein.');
  const row=await kingRpc('save',kingArgs({p_result:{id:g.id,a,b,winner,side_a:g.sides[0],side_b:g.sides[1]}}));
  kingApply(row);g.date=row.last_saved_at;
  kotWinnersLoaded=false;
 }else{
  const payload={client_match_id:g.id,player_a:a,player_b:b,winner,recorded_by:user.id,played_at:g.date,side_a:g.sides[0],side_b:g.sides[1]};
  const {error}=await client.from('ruefner_match_results').insert(payload);
  if(error&&error.code!=='23505')throw error;
  if(error){
   const {data,error:readError}=await client.from('ruefner_match_results').select('player_a,player_b,winner').eq('client_match_id',g.id).single();
   if(readError||data?.player_a!==a||data?.player_b!==b||data?.winner!==winner)throw Error('Diese Spiel-ID existiert bereits mit anderen Daten. Bitte Administrator kontaktieren.');
  }
 }
 cloudResultsLoaded=false;cloudResultsError='';
}

function friendship(){
 if(!onlineDirectoryLoaded&&!onlineDirectoryLoading&&!onlineDirectoryError)setTimeout(loadOnlinePlayers,0);
 const directoryMessage=onlineDirectoryLoading?'Online-Spieler werden geladen …':onlineDirectoryError||'Online-Spieler geladen.';
 return `<div class="section"><h2>🏓 Freundschaftsspiel</h2></div><div class="panel">${onlineDirectoryLoading||onlineDirectoryError?`<p class="muted">${esc(onlineDirectoryLoading?'Online-Spieler werden geladen …':onlineDirectoryError)}</p>`:''}${pairPicker()}${btn('Spiel starten',"startFriendly()")}</div><div class="panel">${btn('📜 Spielverlauf',"go('friendArchive')",'secondary')}</div>`;
}
function pairPicker(ids){const ps=ids||db.players.filter(p=>!p.isDeleted).filter((p,i,arr)=>arr.findIndex(q=>q.name.toLocaleLowerCase('de')===p.name.toLocaleLowerCase('de'))===i).map(p=>p.id);return `<div class="field"><label style="color:#69baff;font-weight:800">Spieler 1</label><select id="p1">${ps.map(p=>`<option value="${p}">${esc(name(p))}</option>`).join('')}</select></div><div class="field"><label style="color:#ff788e;font-weight:800">Spieler 2</label><select id="p2">${ps.map((p,i)=>`<option value="${p}" ${i===1?'selected':''}>${esc(name(p))}</option>`).join('')}</select></div>`}
function startTraining(){if(!requireProfile())return;startMatch(db.current,'COM','training',null,Number(document.getElementById('difficulty').value),document.getElementById('trainingRerack').value==='yes')}
function startFriendly(){if(db.players.length<2)return showAppAlert('Erstelle zuerst mindestens zwei Profile.');const a=document.getElementById('p1').value,b=document.getElementById('p2').value;if(a===b)return showAppAlert('Bitte zwei unterschiedliche Spieler wählen.');startMatch(a,b,'friendly')}
function newSide(){return {achievementFormations:[],achievementEggsOfSteel:false,achievementConsecutiveMisses:0,achievementMissStreak15:false,achievementMissedMatchballs:0,achievementTurnHits:0,achievementTurnCups:0,achievementTurnBombFinishes:0,achievementMaxTurn:0,achievementFirstTurn:0,achievementLastTurn:0,achievementReceivedSix:false,achievementSix:false,achievementMissStart:0,achievementColdStart:false,achievementPantsTurns:0,achievementPantsStartTurn:0,achievementPantsAward:false,achievementPantsActive:false,achievementFirstHitDone:false,achievementComboFinish:false,achievementFourFinish:false,achievementDeathCup:false,achievementOwnGoal:false,achievementComeback:false,turns:0,finishAttempts:0,finishHits:0,normalFinishes:0,comboFinishes:0,bombFinishes:0,deathCupFinishes:0,islandFinishes:0,trickAttempts:0,trickHits:0,islandAttempts:0,islandHits:0,cups:Array.from({length:10},(_,i)=>i),layout:10,positions:formationCoords(10,0),reracked:false,shots:0,hits:0,bombs:0,combos:0}}
function formationCoords(n,v){
 const pattern=(formationPatterns[n]||formationPatterns[10])[v]||(formationPatterns[n]||formationPatterns[10])[0];
 const maxRow=Math.max(...pattern.map(([r])=>r));
 // Jeder Becher liegt auf dem ursprünglichen Dreiecksraster, keine gestreckten Reihen.
 // Hinterste Reihe immer am Tischende, unabhängig von der Becherzahl.
 return pattern.map(([r,c])=>({x:145+c*53,y:206-(maxRow-r)*46}));
}
function startMatch(a,b,kind,ref=null,difficulty=0,trainingRerack=true){
 if(kind!=='training'){
  pendingStart={a,b,kind,ref,difficulty};view='firstThrow';render();return;
 }
 beginMatch(a,b,kind,ref,difficulty,0,trainingRerack);
}
function firstThrow(){
 if(!pendingStart)return `<div class="notice">Kein Spiel ausgewählt.</div>${btn('Zurück',"go('home')")}`;
 const {a,b,kind}=pendingStart;
 return `<div class="section"><h2>🎯 Wer beginnt?</h2><p class="muted">${kind==='league'?'Premier League':kind==='king'?'King of the Table':'Freundschaftsspiel'} · ${esc(name(a))} gegen ${esc(name(b))}</p></div><div class="panel"><p>Wähle, wer den ersten Wurf macht:</p><div class="row">${btn(esc(name(a))+' beginnt','chooseFirstThrow(0)')}${btn(esc(name(b))+' beginnt','chooseFirstThrow(1)')}</div><p>${btn('Abbrechen',"cancelFirstThrow()",'secondary')}</p></div>`;
}
function cancelFirstThrow(){const kind=pendingStart?.kind;pendingStart=null;go(kind==='league'?'league':kind==='king'?'king':'friendship')}
function chooseFirstThrow(side){
 if(!pendingStart||![0,1].includes(side))return;
 const {a,b,kind,ref,difficulty}=pendingStart;pendingStart=null;
 if(kind==='league'){
  const first=side===0?a:b,second=side===0?b:a;
  beginMatch(first,second,kind,ref,difficulty,0);
 }else beginMatch(a,b,kind,ref,difficulty,side);
}
function beginMatch(a,b,kind,ref,difficulty,firstTurn,trainingRerack=true){
 liveStatsOpen=false;liveLast="";
 match={id:id(),startedAt:Date.now(),a,b,kind,ref,difficulty,trainingRerack,sides:[newSide(),newSide()],turn:firstTurn,round:[],pending:null,bonus:false,comboActive:false,comboBonusThrows:0,tricks:0,bonusPhase:false,bonusType:null,awaitingTrick:false,finished:false,log:[],undo:[],pants:[{firstHit:false,down:false},{firstHit:false,down:false}]};
 match.sides[firstTurn].turns=1;
 match.turnStartShots=match.sides[firstTurn].shots;
 match.achievementTurnStart=[10,10];window.history.pushState({ruefnerView:'game'},'','#game');view='game';render();if(isComTurn())computerTurn();
}
const trickNames=['Extra hoch','Unter dem Bein','Augen zu','Rückwärts','Falsche Hand','Zweimal auf den Tisch','Pfeilbogen 🏹'];
const trickWeights=[22,18,17,13,17,11,2];
const trickFactors=[.75,.55,.55,.4,.6,.35,.12];
function randomTrick(){let r=Math.random()*trickWeights.reduce((a,b)=>a+b,0);for(let i=0;i<trickWeights.length;i++){r-=trickWeights[i];if(r<0)return i}return 0}
function trickCount(){return match.tricks||0}
function startNextTrick(){
 if(trickCount()<=0){endRound();return}
 match.tricks--;
 if(isComTurn()){match.awaitingTrick=true;match.bonusPhase=false;match.bonusType=null;render()}
 else{match.bonusPhase=true;match.bonusType=match.kind==='training'?randomTrick():null;if(match.kind==='training')showTrickFlash(trickNames[match.bonusType]);render()}
}
function finishTrick(){
 ui.trickFlash=null;clearTimeout(trickFlashTimer);match.bonusPhase=false;match.bonusType=null;
 if(match.islandAfterTricks){
  if(trickCount()<=0||!match.sides[boardIndex()].cups.length){processIslandChoices();return;}
  startNextTrick();return;
 }
 if(checkWin())return;
 startNextTrick();
}

function isComTurn(){return match.kind==='training'&&match.turn===1}
function isHumanTurn(){return !isComTurn()}
function boardIndex(){return 1-match.turn}
function islandCandidates(){
 if(!match||match.finished)return [];
 const s=match.sides[boardIndex()];
 return s.cups.filter(c=>!s.cups.some(other=>other!==c&&Math.hypot(s.positions[c].x-s.positions[other].x,s.positions[c].y-s.positions[other].y)<56));
}
function canIsland(){return !!match&&!match.finished&&!match.pending&&!match.islandChoice&&!ui.ownGoal&&!isComTurn()&&!match.awaitingTrick&&!match.bonusPhase&&!match.islandActive&&match.round.length<2&&islandCandidates().length>0;}
function toggleIsland(){if(!match||match.finished||match.pending||match.islandChoice||isComTurn()||match.awaitingTrick||match.bonusPhase||ui.ownGoal)return;if(ui.islandActive){ui.islandActive=false;render();return;}if(!canIsland())return;ui.islandActive=true;render();}
function islandSelectionDone(){
 match.islandChoice=null;
 processIslandChoices();
}
function chooseIslandBonus(side,c){
 const p=match?.islandChoice;
 if(!p||p.side!==side||!p.allowed.includes(c))return;
 snapshot();removeIslandCup(side,c);islandSelectionDone();
}
// An actual extra/penalty cup can briefly expose an Island formation even
// if another queued choice is resolved without rendering in between.
function removeIslandCup(side,c){
 removeCups(side,[c]);
 recordProjectedFormation(side);
}
// Island choices are deliberately deferred until BOTH throws have been recorded.
// This keeps the second throw available and preserves bombs/combinations.
function processIslandChoices(){
 if(!match||match.finished)return;
 const queue=match.islandQueue||[];
 while(queue.length){
  const q=queue.shift();
  const hitCups=new Set(match.round.filter(x=>x.cup!==undefined).map(x=>x.cup));
  const allowed=match.sides[q.side].cups.filter(c=>q.kind==='miss'||!hitCups.has(c));
  if(!allowed.length)continue;
  // If only one additional opponent cup can be removed, there is no
  // meaningful choice. Remove it automatically, including on throw two.
  // Keep processing queued penalties before showing the winner.
  if(q.kind==='hit'&&allowed.length===1){
   removeIslandCup(q.side,allowed[0]);
   continue;
  }
  // When the opponent's last cups are already covered by this round's
  // successful shots and Island bonuses, the match is decided. Settle a
  // missed-Island penalty automatically rather than requesting another tap.
  // The cup is still removed so the final cup difference stays correct.
  const opponent=1-match.turn;
  const opponentWillBeEmpty=match.sides[opponent].cups.every(c=>hitCups.has(c));
  if(q.kind==='miss'&&opponentWillBeEmpty){
   removeIslandCup(q.side,allowed[0]);
   continue;
  }
  match.islandChoice={kind:q.kind,side:q.side,allowed};
  render();return;
 }
 match.islandQueue=[];
 if(match.islandAfterTricks){match.islandAfterTricks=false;endRound();return;}
 resolveRound();
}
function finishRegularThrows(){
 if(match.round.length!==2)return;
 // A bomb removes the hit cup plus three others. Every successful Island
 // removes one more. If that covers all cups, finish without any selection.
 const hits=match.round.filter(q=>q.cup!==undefined);
 const islandHits=hits.filter(q=>q.island).length;
 const target=boardIndex(),remaining=match.sides[target].cups.length;
 if(hits.length===2&&hits[0].cup===hits[1].cup&&remaining<=4+islandHits){
  const own=match.sides[match.turn];
  own.bombs++;own.finishHits++;own.bombFinishes++;own.achievementTurnBombFinishes=(own.achievementTurnBombFinishes||0)+1;
  // Direkter Bombenfinish: vier Becher zu Beginn der aktuellen Aufnahme,
  // vier durch diese Bombe entfernt. Vor removeCups/checkWin markieren.
  if(remaining===4 && match.achievementTurnStart?.[match.turn]===4 &&
     (own.achievementTurnCups||0)===0 && islandHits===0){
    own.achievementFourFinish=true;
  }
  removeCups(target,[...match.sides[target].cups]);
  checkWin();
  return;
 }
 // Resolve successful Island bonuses first. Only afterwards settle penalties.
 // Otherwise a miss on throw one wrongly prompts for an own cup before the
 // winning Island bonus from throw two has been selected.
 match.islandQueue=match.round.filter(q=>q.island).map(q=>({kind:q.miss?'miss':'hit',side:q.miss?match.turn:q.side})).sort((a,b)=>(a.kind==='miss')-(b.kind==='miss'));
 // A returned ball is a regular miss, followed by a trickshot. Remove the
 // ordinary hit first, but keep the Island bonus/penalty for AFTER the trick.
 if(trickCount()>0&&match.islandQueue.length&&hits.length<=1){
  if(hits.length)removeCups(target,[hits[0].cup]);
  match.round=[];match.islandAfterTricks=true;
  if(!match.sides[target].cups.length){processIslandChoices();return;}
  startNextTrick();return;
 }
 processIslandChoices();
}

function cupBoard(sideIndex){
 const s=match.sides[sideIndex],target=boardIndex(),pending=match.pending?.side===sideIndex,allowed=match.pending?.allowed||[];
 const islandChoice=match.islandChoice&&match.islandChoice.side===sideIndex;
 const ownGoalActive=ui.ownGoal&&sideIndex===match.turn;
 const active=match.islandChoice?islandChoice:(ui.ownGoal?ownGoalActive:(match.pending?pending:!match.finished&&isHumanTurn()&&sideIndex===target&&!match.awaitingTrick));
 return `<div class="cupfield ${sideIndex===1?'upper-field':'lower-field'} ${sideIndex===target?'attack-board':'defence-board'}" onclick="boardMiss(event,${sideIndex})"><div class="cups ${sideIndex===1?'board-top':'board-bottom'}">${s.cups.map(c=>{
  const pos=s.positions[c]||{x:145,y:115};const canTap=active&&(match.islandChoice?match.islandChoice.allowed.includes(c):(ui.ownGoal||!pending||allowed.includes(c)))&&(ui.islandActive?islandCandidates().includes(c):true);
  const depth=sideIndex===1?230-pos.y:pos.y;
  return `<button class="cup ${sideIndex===1?'red':'blue'} ${(pending&&allowed.includes(c))||(match.islandChoice?.side===sideIndex&&match.islandChoice.allowed.includes(c))||(ui.ownGoal&&sideIndex===match.turn)?'candidate':''} ${match.round.some(q=>q.cup===c&&q.side===sideIndex)?'pending':''}" style="left:${pos.x/290*100}%;top:${(sideIndex===1?230-pos.y:pos.y)/230*100}%;z-index:${Math.round(sideIndex===1?230-pos.y:pos.y)}" ${canTap?'':'disabled'} onclick="tapCup(${sideIndex},${c});event.stopPropagation()" aria-label="Becher ${c+1}"></button>`;
 }).join('')}</div></div>`;
}
function boardTableMiss(e){if(ui.pantsFlash)return;if(e.target.closest('button,.table-side-label,.game-actions,.game-exit,.trick-flash'))return;if(match?.pending||match?.islandChoice||match?.finished||match?.awaitingTrick||ui.ownGoal||!isHumanTurn())return;missShot()}
function boardMiss(e,side){if(ui.pantsFlash)return;if(ui.ownGoal)return;e.stopPropagation();if(e.target.closest('button')||match.pending||match.islandChoice||match.finished||!isHumanTurn()||match.awaitingTrick)return;missShot()}
function game(){
 if(!match)return `<div class="notice">Kein aktives Spiel.</div>`;
 const a=match.a,b=match.b,owner=match.turn;
 const notice=match.islandChoice?(match.islandChoice.kind==='hit'?'🏝️ Island getroffen! Gegner wählt einen zusätzlichen Becher.':'🏝️ Island verfehlt! Wähle einen eigenen Becher zum Entfernen.'):ui.islandActive?'🏝️ Island angesagt! Alleinstehenden Becher treffen oder auf den Tisch tippen.':ui.ownGoal?`⚽ Eigentor von ${esc(name([match.a,match.b][match.turn]))}: Tippe einen eigenen Becher an.`:match.pending?'💣 Bombe! Wähle die markierten Becher.':match.finished?'🏆 Spiel beendet.':match.awaitingTrick?'🎩 Wähle einen Trickshot für Rüfner 3000.':match.bonusPhase?`🎩 Trickshot: ${match.bonusType==null?'Frei wählbar':esc(trickNames[match.bonusType])} · jetzt ausführen!${trickCount()?' · danach noch ein Trickshot':''}`:`🎯 ${esc(name([a,b][owner]))} ist dran · Wurf ${match.round.length+1} von 2${trickCount()?' · '+trickCount()+' Trickshot(s) vorgemerkt':''}`;
 const controls=`<div class="game-actions">${btn('↶','undoShot()','secondary action-icon undo-icon')}${canRerack()?btn('🔄','showRerack()','secondary action-icon'):''}${!match.finished&&isHumanTurn()&&!match.pending&&!match.islandChoice&&!match.bonusPhase&&!match.awaitingTrick&&match.round.length<2?btn('🎩','requestTrick()','secondary action-icon'):''}${ui.ownGoal?btn('✕','cancelOwnGoal()','secondary action-icon own-goal-cancel'):''}${!ui.ownGoal&&!match.finished&&match.kind!=='training'&&!match.pending&&!match.islandChoice?btn('💀','deathCup()','secondary action-icon')+btn('⚽','ownGoal()','secondary action-icon'):''}${!match.finished&&!match.pending&&!match.islandChoice&&!isComTurn()&&(ui.islandActive||canIsland())?`<button class="btn secondary action-icon island-action ${ui.islandActive?'island-on':''}" onclick="toggleIsland()" aria-label="Island ansagen">🏝️</button>`:''}</div>`;
 return `<div class="game-screen">${(match.pending||match.islandChoice||ui.islandActive||match.bonusPhase||match.awaitingTrick||ui.ownGoal)?`<div class="fullscreen-status" aria-live="polite">${notice}</div>`:''}<div class="table-with-actions"><div class="matchstack" onclick="boardTableMiss(event)"><div class="table-side-label player-top ${owner===1?'is-active':''}">${avatar(b)}<div class="player-label"><span class="player-status"><strong>${esc(name(b))}</strong>${comDifficultyLabel(match,b)}${owner===1?`<span class="throw-count"> · Wurf ${Math.min(match.round.length+1,2)} von 2</span>`:''}</span></div></div>${cupBoard(1)}<div class="table-middle-line"></div>${cupBoard(0)}<div class="table-side-label player-bottom ${owner===0?'is-active':''}">${avatar(a)}<div class="player-label"><span class="player-status"><strong>${esc(name(a))}</strong>${comDifficultyLabel(match,a)}${owner===0?`<span class="throw-count"> · Wurf ${Math.min(match.round.length+1,2)} von 2</span>`:''}</span></div></div>${controls}<button class="live-stats-tab" onclick="event.stopPropagation();openLiveStats()" aria-label="Live-Matchstatistik öffnen" title="Live-Matchstatistik">STATISTIK</button><button class="game-exit" onclick="cancelMatch()" aria-label="Spiel abbrechen">✕</button></div></div>${liveStatsMarkup()}${ui.rerack?rerackPanel():''}${ui.pantsFlash&&Date.now()<ui.pantsFlash.until?`<div class="trick-flash" role="alert" aria-live="assertive" onclick="dismissPantsFlash(event)" ontouchend="event.stopPropagation()"><div class="trick-flash-inner"><div class="trick-flash-title">${esc(ui.pantsFlash.label)}</div><div class="trick-flash-task">Antippen zum Schliessen</div></div></div>`:''}${ui.trickFlash&&Date.now()<ui.trickFlash.until?`<div class="trick-flash" role="status" aria-live="polite" onclick="dismissTrickFlash();event.stopPropagation()"><div class="trick-flash-inner"><div class="trick-flash-title">🎩 TRICKSHOT!</div><div class="trick-flash-task">${esc(ui.trickFlash.label)}</div></div></div>`:''}${match.awaitingTrick?`<div class="trick-choice-backdrop" role="dialog" aria-modal="true" aria-label="Trickshot für COM wählen"><div class="trick-choice-modal"><div class="trick-choice-title">🎩 RÜFNER 3000 TRICKSHOT!</div><p>Welchen Trickshot muss der COM machen?</p><div class="trick-choice-grid">${trickNames.map((t,i)=>`<button class="btn secondary" onclick="chooseComTrick(${i})">${esc(t)}</button>`).join('')}</div></div></div>`:''}${ui.deathCup&&!match.finished?`<div class="trick-choice-backdrop" role="dialog" aria-modal="true" aria-label="Death Cup Sieger wählen"><div class="trick-choice-modal"><div class="trick-choice-title">💀 DEATH CUP!</div><p>Wer ist der Sieger?</p><div class="trick-choice-grid">${btn('🔵 '+esc(name(match.a)),'chooseDeathCupWinner(0)')}${btn('🔴 '+esc(name(match.b)),'chooseDeathCupWinner(1)')}</div><p>${btn('Abbrechen','cancelDeathCup()','secondary')}</p></div></div>`:''}${match.finished?`<div class="victory-overlay" role="dialog" aria-modal="true" aria-label="Spiel beendet"><div class="victory-card"><div class="victory-trophy">🏆</div><h2>${esc(name(match.winner))} gewinnt!</h2>${match.kind==='training'?'':'<p>Was möchtest du mit dem Ergebnis machen?</p>'}<div class="victory-buttons">${match.kind==='training'?btn('🏠 Zurück zum Menü','finishMatch()'):match.kind==='king'?btn(cloudSaving?'Speichert online …':'📊 Weiter zur Match-Statistik','finishMatch()',cloudSaving?'secondary':''):btn(cloudSaving?'Speichert online …':match.kind==='league'?'🏆 Ergebnis abschliessen':'💾 Ergebnis speichern','finishMatch()',cloudSaving?'secondary':'')}${match.kind!=='training'&&!cloudSaving&&!match.kingOnlineSaved&&!match.plOnlineSaved?btn('Nicht speichern','discardFinishedMatch()','secondary'):''}${cloudSaving||match.kingOnlineSaved||match.plOnlineSaved?'':btn('↶ Letzten Wurf rückgängig','undoShot()','secondary')}</div></div></div>`:''}<div class="panel match-stats"><div class="row between"><span class="muted">${esc(name(a))}: ${match.sides[0].hits}/${match.sides[0].shots} Treffer · ${match.sides[0].bombs} Bomben</span><span class="muted">${esc(name(b))}: ${match.sides[1].hits}/${match.sides[1].shots} Treffer · ${match.sides[1].bombs} Bomben</span></div></div></div>`;
}
function snapshot(){match.undo.push(JSON.stringify({...match,undo:[]}));if(match.undo.length>30)match.undo.shift()}
function undoShot(){if(!match?.undo.length||cloudSaving||match.kingOnlineSaved||match.plOnlineSaved)return;const old=match.undo.pop(),remaining=match.undo;match=JSON.parse(old);match.undo=remaining;ui.rerack=false;ui.islandActive=false;ui.pantsFlash=null;clearTimeout(pantsFlashTimer);render()}
function removeCups(side,cups){
 const s=match.sides[side],before=s.cups.length;
 s.cups=s.cups.filter(c=>!cups.includes(c));
 const removed=before-s.cups.length;
 if(removed&&match&&match.turn!==side&&s.cups.length===1&&match.sides[match.turn].cups.length>=5){
  s.achievementComeback=true;
 }
 if(removed&&match&&match.turn!==side){
  const own=match.sides[match.turn];
  own.achievementTurnCups=(own.achievementTurnCups||0)+removed;
  own.achievementMaxTurn=Math.max(own.achievementMaxTurn||0,own.achievementTurnCups);
  if(own.turns===1)own.achievementFirstTurn=(own.achievementFirstTurn||0)+removed;
  if(match.sides[side].cups.length===0)own.achievementLastTurn=own.achievementTurnCups;
  if(own.achievementTurnCups>=6)own.achievementSix=true;
  s.achievementReceivedSix=s.achievementReceivedSix||own.achievementTurnCups>=6;
 }
}
// Equilateral triangular cup grid: avoid tiny pixel rounding differences (53 vs 46).
function bombDistance(origin,pos){
 const dx=(pos.x-origin.x)/53,dy=(pos.y-origin.y)/46;
 return Math.round((4*dx*dx+3*dy*dy)*10000)/10000;
}
function settleBomb(){
 const p=match.pending;if(!p)return;
 const side=match.sides[p.side];
 while(p.remaining>0&&side.cups.length){
  const ordered=side.cups.map(c=>({c,d:bombDistance(p.origin,side.positions[c])})).sort((a,b)=>a.d-b.d);
  const boundary=ordered[Math.min(p.remaining-1,ordered.length-1)].d;
  const forced=ordered.filter(o=>o.d<boundary-0.0001).map(o=>o.c);
  if(!forced.length){p.allowed=ordered.filter(o=>Math.abs(o.d-boundary)<0.0001).map(o=>o.c);break;}
  removeCups(p.side,forced);p.remaining-=forced.length;
 }
 if(p.remaining<=0||!side.cups.length){match.pending=null;afterBomb();return;}
 if(p.allowed.length===p.remaining){removeCups(p.side,p.allowed);match.pending=null;afterBomb();return;}
}
function tapCup(side,c){
 if(ui.pantsFlash)return;
 if(!match||match.finished)return;
 if(match.islandChoice){chooseIslandBonus(side,c);return;}
 if(ui.ownGoal){
  if(side!==match.turn||!match.sides[side].cups.includes(c))return;
  snapshot();ui.ownGoal=false;match.sides[side].achievementOwnGoal=true;removeCups(side,[c]);if(!checkWin())render();return;
 }
 if(match.pending){
  if(side!==match.pending.side||!match.pending.allowed.includes(c))return;
  snapshot();removeCups(side,[c]);match.pending.remaining--;
  if(match.pending.remaining<=0||!match.sides[side].cups.length){match.pending=null;afterBomb();}
  else settleBomb();
  render();return;
 }
 if(side!==boardIndex()||isComTurn()||match.awaitingTrick)return;
 if(ui.islandActive&&!islandCandidates().includes(c))return;
 snapshot();recordPantsHit(side,c);recordHit(side,c);
}
// A second regular throw can finish via combo (2 cups) or bomb (up to 4).
// Count the opportunity on the throw, including misses, not on resolution.
function isSecondThrowFinishChance(){
 if(!match||match.bonusPhase||match.round.length!==1)return false;
 const first=match.round[0];
 const remaining=match.sides[boardIndex()].cups.length;
 return first.cup!==undefined && remaining>=2 && remaining<=4;
}
function isDeferredIslandFinishChance(){
 return !!(match.bonusPhase&&match.islandAfterTricks&&match.sides[boardIndex()].cups.length===2&&match.islandQueue?.some(q=>q.kind==='hit'));
}
function recordHit(side,c){
 const own=match.sides[match.turn];own.achievementConsecutiveMisses=0;own.achievementTurnHits=(own.achievementTurnHits||0)+1;const lastCup=match.sides[side].cups.length===1;const secondFinish=isSecondThrowFinishChance();const firstRegular=match.round.length===0&&!match.bonusPhase&&!match.comboActive&&!match.comboBonusThrows;own.shots++;own.hits++;if((secondFinish||ui.islandActive&&match.sides[side].cups.length===2)&&!lastCup)own.finishAttempts++;if(ui.islandActive){own.islandAttempts++;own.islandHits++;if(match.kind!=='training'&&own.cups.length===1)own.achievementEggsOfSteel=true;}if(lastCup){own.finishAttempts++;own.finishHits++;own.normalFinishes++;if(firstRegular)match.halfTurnWinner=match.turn;}if(match.bonusPhase){own.trickAttempts++;own.trickHits++;}
 if(match.bonusPhase){if(isDeferredIslandFinishChance()){own.finishAttempts++;own.finishHits++;own.islandFinishes++;}removeCups(side,[c]);recordProjectedFormation(side);finishTrick();return}
 const island=!!ui.islandActive;ui.islandActive=false;
 if(match.comboBonusThrows>0)match.comboBonusThrows--;match.round.push({side,cup:c,island});
 // Jeden echten Treffer vor jeder weiteren Auflösung auswerten. So zählt
 // z. B. ein UFO auch dann, wenn der nächste Wurf oder ein Island-Bonus es zerstört.
 recordProjectedFormation(side);
 // With only two cups left, a successful Island on the first throw
 // necessarily removes both cups: the hit cup and one Island bonus cup.
 if(island&&match.round.length===1&&match.sides[side].cups.length===2){
  own.finishHits++;own.islandFinishes=(own.islandFinishes||0)+1;
  removeCups(side,[...match.sides[side].cups]);checkWin();return;
 }
 if(island&&match.round.length===2&&match.sides[side].cups.length===2&&match.round[0].miss){
  own.finishHits++;own.islandFinishes=(own.islandFinishes||0)+1;
 }
 if(match.sides[side].cups.length===1){removeCups(side,[c]);checkWin();return}
 if(match.round.length<2){render();return}
 finishRegularThrows();
}
function missShot(){
 if(ui.pantsFlash)return;
 if(!match||match.finished||match.pending||match.islandChoice||isComTurn()||match.awaitingTrick)return;
 snapshot();
 const thrower=match.sides[match.turn],target=match.sides[boardIndex()];
 const previousHit=match.round.length===1&&match.round[0].cup!==undefined;
 // Direct finish at one cup, or decisive second throw after first hit
 // (bomb with 2–4 cups, or combo with 2 cups). Count each miss only once.
 if(target.cups.length===1 || isDeferredIslandFinishChance() || ui.islandActive&&target.cups.length===2 || (target.cups.length>=2&&target.cups.length<=4&&previousHit))
  thrower.achievementMissedMatchballs++;
 thrower.achievementConsecutiveMisses=(thrower.achievementConsecutiveMisses||0)+1;
 if(thrower.achievementConsecutiveMisses>=15)thrower.achievementMissStreak15=true;
 if(!match.sides[match.turn].achievementFirstHitDone){
  match.sides[match.turn].achievementMissStart++;
  if(match.sides[match.turn].achievementMissStart>=8)match.sides[match.turn].achievementColdStart=true;
 }
 match.sides[match.turn].shots++;if(isSecondThrowFinishChance()||isDeferredIslandFinishChance()||match.sides[boardIndex()].cups.length===1||ui.islandActive&&match.sides[boardIndex()].cups.length===2)match.sides[match.turn].finishAttempts++;if(ui.islandActive)match.sides[match.turn].islandAttempts++;if(match.bonusPhase)match.sides[match.turn].trickAttempts++;
 if(match.bonusPhase){finishTrick();return}
 const island=!!ui.islandActive;ui.islandActive=false;
 if(match.comboBonusThrows>0)match.comboBonusThrows--;match.round.push({miss:true,island});
 if(match.round.length===2)finishRegularThrows();else render();
}
function resolveRound(){const r=match.round,side=boardIndex(),own=match.sides[match.turn];if(r.length!==2)return;const hits=r.filter(q=>q.cup!==undefined);if(hits.length===2&&hits[0].cup===hits[1].cup){own.bombs++;if(match.sides[side].cups.length<=4){own.finishHits++;own.bombFinishes++;own.achievementTurnBombFinishes=(own.achievementTurnBombFinishes||0)+1;
  if(match.sides[side].cups.length===4&&match.achievementTurnStart[match.turn]===4)own.achievementFourFinish=true; // Genau vier Becher zu Beginn und beim Bombentreffer
 }const c=hits[0].cup,origin=match.sides[side].positions[c];removeCups(side,[c]);if(match.sides[side].cups.length<=3){removeCups(side,[...match.sides[side].cups]);afterBomb();return}const remaining=3;if(remaining){match.pending={side,origin,remaining,allowed:[]};settleBomb();if(match.pending&&match.kind==='training'&&side===1){autoBomb();return}render();return}afterBomb();return}if(hits.length===2){own.combos++;if(match.sides[side].cups.length===2){own.finishHits++;own.comboFinishes++;
  if(match.achievementTurnStart[match.turn]===2&&!match.comboActive&&!match.comboBonusThrows)own.achievementComboFinish=true;
 }match.comboActive=true;match.comboBonusThrows=2;ui.rerack=false;removeCups(side,hits.map(q=>q.cup));match.round=[];if(checkWin())return;render();if(isComTurn())setTimeout(computerTurn,300);return}if(hits.length)removeCups(side,[hits[0].cup]);afterNormalRound()}
function afterBomb(){if(checkWin())return;match.round=[];match.bonus=false;match.comboActive=true;match.comboBonusThrows=2;ui.rerack=false;render();if(isComTurn())setTimeout(computerTurn,350)}
function afterNormalRound(){
 if(checkWin())return;
 match.round=[];
 startNextTrick();
}
function checkWin(){
 if(match.sides[0].cups.length&&match.sides[1].cups.length)return false;
 // Sicherheitsprüfung für den Vierer-Todesstoss: Eine Bombe beendet eine
 // Aufnahme, die mit genau vier gegnerischen Bechern begonnen hat.
 // Die Prüfung erfolgt vor dem Zurücksetzen des Zugzustands und bleibt
 // auch bei den unterschiedlichen Bomben-Auswahlpfaden zuverlässig.
 const winningSide=match.turn;
 const attacker=match.sides[winningSide];
 const defender=match.sides[1-winningSide];
 if(defender.cups.length===0 &&
    match.achievementTurnStart?.[winningSide]===4 &&
    attacker.achievementTurnCups===4 &&
    attacker.achievementTurnBombFinishes>0){
   attacker.achievementFourFinish=true;
 }

 ui.trickFlash=null;clearTimeout(trickFlashTimer);match.finished=true;match.endedAt=Date.now();match.winner=match.sides[0].cups.length===0&&match.sides[1].cups.length===0?[match.a,match.b][match.turn]:(match.sides[0].cups.length===0?match.b:match.a);
 match.round=[];match.pending=null;match.islandChoice=null;match.islandQueue=[];match.islandAfterTricks=false;ui.islandActive=false;match.bonus=false;match.tricks=0;match.bonusPhase=false;match.awaitingTrick=false;
 render();return true;
}
function endRound(){
 if(checkWin())return;
 match.round=[];match.islandChoice=null;match.islandQueue=[];match.islandAfterTricks=false;ui.islandActive=false;match.bonus=false;match.tricks=0;match.bonusPhase=false;match.bonusType=null;match.awaitingTrick=false;
 // Eine abgeschlossene eigene Aufnahme wird erst beim Zugwechsel gezählt.
 const ended=match.sides[match.turn];
 if(ended.achievementPantsActive&&ended.turns>ended.achievementPantsStartTurn&&ended.achievementTurnHits===0){
  ended.achievementPantsTurns=(ended.achievementPantsTurns||0)+1;
  if(ended.achievementPantsTurns>=3)ended.achievementPantsAward=true;
 }
 ended.achievementTurnCups=0;ended.achievementTurnHits=0;ended.achievementTurnBombFinishes=0;
 match.turn=1-match.turn;match.sides[match.turn].turns++;
 match.turnStartShots=match.sides[match.turn].shots;
 match.achievementTurnStart[match.turn]=match.sides[1-match.turn].cups.length;
 match.comboActive=false;match.comboBonusThrows=0;ui.rerack=false;render();
 if(isComTurn())setTimeout(computerTurn,500);
}
function autoBomb(){
 while(match.pending){
  const p=match.pending,c=p.allowed[Math.floor(Math.random()*p.allowed.length)];
  if(c===undefined)break;
  removeCups(p.side,[c]);p.remaining--;
  if(p.remaining<=0||!match.sides[p.side].cups.length){match.pending=null;afterBomb();break;}
  settleBomb();
 }
 render();
}
function requestTrick(){
 if(!match||match.finished||match.pending||match.islandChoice||isComTurn()||match.bonusPhase||match.awaitingTrick||match.round.length>=2)return;
 snapshot();match.tricks=(match.tricks||0)+1;
 // Der zurückgekommene Ball ist ein Fehlwurf; der Zusatzwurf erfolgt erst nach beiden Normalwürfen.
 const own=match.sides[match.turn],island=!!ui.islandActive;
 own.shots++;if(isSecondThrowFinishChance()||match.sides[boardIndex()].cups.length===1||island&&match.sides[boardIndex()].cups.length===2)own.finishAttempts++;
 if(island)own.islandAttempts++;ui.islandActive=false;
 if(match.comboBonusThrows>0)match.comboBonusThrows--;match.round.push({miss:true,returned:true,island});
 if(match.round.length===2)finishRegularThrows();else render();
}
function chooseComTrick(i){if(!match?.awaitingTrick||i<0||i>=trickNames.length)return;snapshot();match.awaitingTrick=false;match.bonusType=i;match.bonusPhase=true;showTrickFlash(trickNames[i]);render();setTimeout(computerTurn,650)}
function computerTurn(){
 if(!isComTurn()||match.finished||match.pending||match.awaitingTrick)return;
 if(match.bonusPhase){
  snapshot();
  const p=COM_TRICK[match.difficulty]*trickFactors[match.bonusType];
  const target=match.sides[0];match.sides[1].shots++;match.sides[1].trickAttempts++;if(target.cups.length===1)match.sides[1].finishAttempts++;
  if(Math.random()<p&&target.cups.length){
   match.sides[1].hits++;match.sides[1].trickHits++;if(target.cups.length===1){match.sides[1].finishHits++;match.sides[1].normalFinishes++;}
   const c=target.cups[Math.floor(Math.random()*target.cups.length)];removeCups(0,[c]);
  }
  finishTrick();return;
 }
 if(canComRerack()&&Math.random()<COM_RERACK[match.difficulty]){
  const n=match.sides[0].cups.length;applyRerack(0,Math.floor(Math.random()*(variantNames[n]?.length||1)),false);
 }
 const p=COM_HIT[match.difficulty];const s=match.sides[1];snapshot();s.shots++;if(match.sides[0].cups.length===1)s.finishAttempts++;if(match.comboBonusThrows>0)match.comboBonusThrows--;
 if(Math.random()<.05){
  match.tricks=(match.tricks||0)+1;match.round.push({miss:true,returned:true});
 }else if(Math.random()<p&&match.sides[0].cups.length){
  s.hits++;if(match.sides[0].cups.length===1){s.finishHits++;s.normalFinishes++;}const target=match.sides[0],c=target.cups[Math.floor(Math.random()*target.cups.length)];
  match.round.push({side:0,cup:c});
  if(target.cups.length===1){if(match.round.length===1&&!match.comboActive)match.halfTurnWinner=1;removeCups(0,[c]);checkWin();return}
 }else match.round.push({miss:true});
 if(match.round.length===2)resolveRound();else{render();setTimeout(computerTurn,550)}
}
function canComRerack(){if(!match||match.kind!=='training'||match.trainingRerack===false||match.turn!==1||match.finished||match.pending||match.round.length||match.comboActive||match.comboBonusThrows>0||match.bonusPhase||match.awaitingTrick)return false;const s=match.sides[0];return !s.reracked&&s.cups.length>=2&&s.cups.length<=6}
function canRerack(){if(match?.kind==='league'||match?.kind==='training'&&match.trainingRerack===false)return false;if(!match||match.finished||match.pending||match.islandChoice||ui.islandActive||match.round.length!==0||match.comboActive||match.comboBonusThrows>0||match.bonusPhase||match.awaitingTrick||isComTurn())return false;const s=match.sides[boardIndex()];return !s.reracked&&s.cups.length>=2&&s.cups.length<=6}
function showRerack(){if(match?.kind==='league'||match?.kind==='training'&&match.trainingRerack===false||!canRerack())return;ui.rerack=true;render()}
function formationPreview(n,v,side){
 const coords=formationCoords(n,v);
 return `<svg viewBox="0 0 190 130" aria-hidden="true">${coords.map(q=>`<circle cx="${95+(q.x-145)*.8}" cy="${side===1?130-(13+(q.y-(206-3*46))*.68):13+(q.y-(206-3*46))*.68}" r="15" fill="${side===1?'#d64b52':'#377fe5'}" stroke="#f6f7fb" stroke-width="3"/>`).join('')}</svg>`;
}
function rerackPanel(){const side=boardIndex(),n=match.sides[side].cups.length;return `<div class="rerack-backdrop" onclick="if(event.target===this)closeRerack()"><div class="panel rerack-panel" role="dialog" aria-modal="true" aria-label="Formation auswählen"><h3>🔄 Formation auswählen</h3><div class="formation-grid">${(variantNames[n]||[]).map((_,i)=>`<button class="formation-choice" onclick="applyRerack(${side},${i},true)" aria-label="Formation ${i+1}">${formationPreview(n,i,side)}</button>`).join('')}</div>${btn('Abbrechen','closeRerack()','secondary')}</div></div>`}
function closeRerack(){ui.rerack=false;render()}
function applyRerack(side,v,redraw=true){if(match?.kind==='league'||match?.kind==='training'&&match.trainingRerack===false)return;if(!match||side!==boardIndex())return;const s=match.sides[side],n=s.cups.length;if(s.reracked||n<2||n>6||match.round.length||(isComTurn()? !canComRerack():!canRerack()))return;const positions=formationCoords(n,v);s.positions={};s.cups.forEach((c,i)=>s.positions[c]=positions[i]);s.reracked=true;ui.rerack=false;if(redraw)render()}
function deathCup(){if(!match||match.kind==='training'||match.finished||match.pending)return;ui.deathCup=true;render()}
function cancelDeathCup(){ui.deathCup=false;render()}
function chooseDeathCupWinner(side){
 if(!match||!ui.deathCup||match.finished||![0,1].includes(side))return;
 snapshot();
 // Der Death Cup ist ein eigener erfolgreicher Wurf und beendet das Spiel.
 // Nur der erste reguläre Wurf der laufenden Aufnahme zählt als halbe Aufnahme.
 const firstRegular=side===match.turn&&match.round.length===0&&!match.bonusPhase&&!match.comboActive&&!(match.comboBonusThrows>0)&&!match.bonus;
 const winnerSide=match.sides[side],loserSide=match.sides[1-side];
 winnerSide.shots++;winnerSide.hits++;
 winnerSide.finishAttempts++;winnerSide.finishHits++;winnerSide.deathCupFinishes=(winnerSide.deathCupFinishes||0)+1;
 winnerSide.achievementDeathCup=true;
 if(firstRegular)match.halfTurnWinner=side;
 // Für PL-Endstand, Becherdifferenz und AVG müssen alle Gegnerbecher weg sein.
 loserSide.cups=[];
 match.finished=true;match.endedAt=Date.now();match.winner=[match.a,match.b][side];match.round=[];match.pending=null;match.islandChoice=null;match.islandQueue=[];match.islandAfterTricks=false;ui.islandActive=false;match.bonus=false;match.tricks=0;match.bonusPhase=false;match.awaitingTrick=false;match.comboActive=false;
 ui.deathCup=false;render();
}
function ownGoal(){if(!match||match.kind==='training'||match.finished||match.pending)return;ui.ownGoal=true;ui.rerack=false;render()}
function cancelOwnGoal(){ui.ownGoal=false;render()}
function discardFinishedMatch(){
 if(!match?.finished||cloudSaving||match.kingOnlineSaved||match.plOnlineSaved)return;
 const discarded=match;
 const discard=()=>{
  if(match!==discarded||cloudSaving||match.kingOnlineSaved||match.plOnlineSaved)return;
  const kind=match.kind;endLive();match=null;liveStatsOpen=false;
  // King: only the unsaved individual match is discarded. Earlier rounds stay intact.
  go(kind==='king'?'king':kind==='league'?'league':'home');
 };
 if(match.kind==='training'){discard();return;}
 showAppConfirm('Das abgeschlossene Spiel und sämtliche Match-Statistiken gehen unwiderruflich verloren.',discard,
  {title:'Wirklich nicht speichern?',acceptText:'Ja, Spiel verwerfen',cancelText:'Abbrechen',cancelFirst:true});
}
function cancelMatch(){
 if(!match)return go('home');if(cloudSaving||match.kingOnlineSaved||match.plOnlineSaved)return;
 if(match.finished&&match.kind!=='training')return discardFinishedMatch();
 showAppConfirm('Spiel wirklich verlassen? Nicht gespeicherte Daten gehen verloren.',()=>{if(cloudSaving||match?.kingOnlineSaved||match?.plOnlineSaved)return;endLive();match=null;go('home')});
}
function showAntiCheat(onDismiss=null){
 if(document.getElementById('ruefner-anticheat'))return;
 const overlay=document.createElement('div');
 overlay.id='ruefner-anticheat';overlay.setAttribute('role','alertdialog');overlay.setAttribute('aria-modal','true');overlay.setAttribute('aria-label','Rüfner Anti-Cheat System 3000');overlay.tabIndex=-1;
 overlay.innerHTML=`<div class="ac-content"><div class="ac-warning">⚠</div><small>RÜFNER ANTI-CHEAT SYSTEM 3000</small><h1>MANIPULATION ERKANNT</h1><h2>Du kleiner Bastard.<br>Wir haben dich erwischt.</h2><p>Unberechtigter Zugriff festgestellt.</p><div class="ac-log" aria-live="polite"></div><div class="ac-track"><div class="ac-fill"></div></div><strong class="ac-percent">0 %</strong><p>Du hättest einfach ehrlich spielen können.</p><small class="ac-reveal" hidden>War nur Spass. 😜<br>Dein Handy wurde natürlich nicht gehackt.</small></div>`;
 const theme=document.querySelector('meta[name="theme-color"]');const previousTheme=theme?.getAttribute('content');
 document.body.appendChild(overlay);document.getElementById('app').inert=true;
 document.documentElement.classList.add('ac-active');
 document.querySelector('meta[name="theme-color"]')?.setAttribute('content','#000000');
 overlay.focus();
 const lines=['[✓] Benutzer identifiziert','[✓] Betrugsversuch registriert','[✓] Rüfner Cyber Security aktiviert','[!] Handy wird gehackt …'];
 const log=overlay.querySelector('.ac-log');lines.forEach((line,i)=>setTimeout(()=>{const row=document.createElement('div');row.textContent=line;log.appendChild(row);},700*i));
 const started=Date.now();const tick=()=>{const elapsed=Date.now()-started;const progress=Math.min(99,Math.floor(elapsed*99/10000));overlay.querySelector('.ac-fill').style.width=progress+'%';overlay.querySelector('.ac-percent').textContent=progress+' %';if(elapsed>=30000){overlay.querySelector('.ac-reveal').hidden=false;clearInterval(timer);
 if(onDismiss){
  const back=document.createElement('button');back.className='btn secondary';back.type='button';back.textContent='Zum Turnier zurück';back.style.cssText='display:block;margin:16px auto 0';overlay.querySelector('.ac-content').appendChild(back);
  back.onclick=()=>{overlay.remove();document.getElementById('app').inert=false;document.documentElement.classList.remove('ac-active');if(previousTheme!=null)theme.setAttribute('content',previousTheme);onDismiss();};
 }}};const timer=setInterval(tick,100);
}
function rejectShortMatch(){
 const isKing=match?.kind==='king';
 endLive();match=null;liveStatsOpen=false;
 if(isKing){go('king');showAntiCheat(()=>{window.history.replaceState({ruefnerView:'king'},'','#king');view='king';render();});}
 else{go('home');showAntiCheat();}
}
async function finishMatch(){
 if(!match?.finished||cloudSaving)return;
 if((['friendly','training'].includes(match.kind)||(match.kind==='king'&&kot?.matches===0))&&Number.isFinite(match.endedAt)&&Number.isFinite(match.startedAt)&&match.endedAt-match.startedAt<60000)return rejectShortMatch();
 if(match.kind==='league'&&!match.plOnlineSaved){
  const l=db.leagues.find(x=>x.id===match.ref?.league);
  if(!l||plCurrentNight(l)!==match.ref.night||(!(match.ref.night===16&&l.finalBestOf===3)&&plGame(l,match.ref.night,match.ref.stage,match.ref.gameNo||1))){
   showAppAlert('Diese Begegnung wurde bereits abgeschlossen oder ist gesperrt.');return;
  }
 }
 const g={id:match.id,date:new Date().toISOString(),a:match.a,b:match.b,winner:match.winner,kind:match.kind,ref:match.ref,difficulty:match.difficulty,sides:match.sides.map((s,i)=>({remaining:s.cups.length,shots:s.shots,hits:s.hits,bombs:s.bombs,combos:s.combos,turns:s.turns-(match.halfTurnWinner===i?.5:0),trickAttempts:s.trickAttempts,trickHits:s.trickHits,islandAttempts:s.islandAttempts,islandHits:s.islandHits,finishAttempts:s.finishAttempts,finishHits:s.finishHits,normalFinishes:s.normalFinishes,comboFinishes:s.comboFinishes,bombFinishes:s.bombFinishes,deathCupFinishes:s.deathCupFinishes||0,islandFinishes:s.islandFinishes||0,
  achievementMaxTurn:s.achievementMaxTurn,achievementFirstTurn:s.achievementFirstTurn,
  achievementLastTurn:s.achievementLastTurn,achievementReceivedSix:s.achievementReceivedSix,
  achievementSix:s.achievementSix,achievementColdStart:s.achievementColdStart,
  achievementPantsAward:s.achievementPantsAward,achievementComboFinish:s.achievementComboFinish,
  achievementFourFinish:s.achievementFourFinish,achievementDeathCup:s.achievementDeathCup,
  achievementOwnGoal:s.achievementOwnGoal,achievementComeback:s.achievementComeback,
  achievementMissStreak15:s.achievementMissStreak15,achievementMissedMatchballs:s.achievementMissedMatchballs,reracked:s.reracked,
  achievementFirstHitDone:s.achievementFirstHitDone,
  achievementFormations:match.kind==='training'?[]:[...(s.achievementFormations||[])],
  achievementEggsOfSteel:match.kind!=='training'&&s.achievementEggsOfSteel===true,
  achievementOpeningOpponentThrows:match.sides[1-i].shots===0}))};
 g.displayDurationMs=(match.endedAt||Date.now())-match.startedAt;
 if(['friendly','league','king'].includes(g.kind))g.sides.forEach(side=>{side.matchDurationMs=g.displayDurationMs;side.archiveKind=g.kind;});
 if(g.kind==='friendly'||g.kind==='league'||g.kind==='king'){
  cloudSaving=true;render();
  try{if(g.kind==='league'){if(!match.plOnlineSaved)await savePlOnline(g);else{plLoaded=false;await loadPlOnline(true);if(!plLoaded)throw Error('Ergebnis ist bereits gespeichert. Aktualisierung fehlgeschlagen. Bitte erneut versuchen.');}}else if(!match.kingOnlineSaved){await saveFriendlyOnline(g);if(g.kind==='king')match.kingOnlineSaved=true;}}
  catch(e){cloudSaving=false;render();showAppAlert((match.plOnlineSaved?'Ergebnis bereits gespeichert: ':'Online-Speichern fehlgeschlagen: ')+(e.message||'Unbekannter Fehler')+'\nBitte erneut versuchen.');return;}
  if(g.kind!=='king'){cloudSaving=false;endLive(g);}
 }
 if(g.kind==='league'){const receipt=match.plFinalReceipt;g.displayDurationMs=(match.endedAt||Date.now())-match.startedAt;completedMatchSummary=g;match=null;go('matchSummary');if(receipt?.champion)showPlCelebration(receipt);return;}
 if(g.kind==='training'){
  db.trainingAchievements=db.trainingAchievements||{};
  const t=db.trainingAchievements[match.a]||(db.trainingAchievements[match.a]={played:false,unbeatable:false});
  t.played=true;
  try{await syncTrainingPlayed();}catch(e){console.warn('Training noch nicht online synchronisiert:',e);}
  if(match.winner===match.a&&match.difficulty===5)t.unbeatable=true;
  if(match.winner===match.a){
   const old=db.record[match.a]??-1;
   db.record[match.a]=Math.max(old,match.difficulty);
   save();
   if(db.record[match.a]>old){
    // Der lokale Rekord bleibt auch bei einem kurzfristigen Netzfehler erhalten.
    try{await syncComRecord(db.record[match.a]);}
    catch(e){console.warn('COM-Rekord noch nicht online:',e);}
   }
  }
 }else{
  if(!db.games.some(x=>x.id===g.id))db.games.push(g);
  if(g.kind==='league'){
   const l=db.leagues.find(l=>l.id===match.ref.league);
   if(l){
    if(!l.games.includes(g.id))l.games.push(g.id);
    if(match.ref.night===16&&champion(l)&&plFinalSeries(l,'third').winner)l.closed=true;
   }
  }
 }
 save();if(g.kind==='king'){cloudSaving=false;if(kot?.winner)loadKotWinners(true);}g.displayDurationMs=(match.endedAt||Date.now())-match.startedAt;completedMatchSummary=g;match=null;go('matchSummary');
}
function restoreArchiveParent(){const dest=archiveReturn;const lid=archiveLeagueId;archiveReturn=null;completedMatchSummary=null;ui={};if(dest==='archivedLeague'&&lid){showArchived(lid,false);return;}view=dest==='archivedLeague'?'league':dest;window.history.replaceState({ruefnerView:view},'','#'+view);render();if(view==='home')refreshLive();}
function closeMatchSummary(){if(archiveReturn){window.history.back();return;}const kind=completedMatchSummary?.kind;if(kind==='king'){if(kot?.winner){completedMatchSummary=null;kot=null;kingControlToken=null;go('home');}else kingNextMatch();return;}completedMatchSummary=null;go(kind==='training'?'home':kind==='league'?'league':'stats')}
function kingNextMatch(){if(!kot||kot.winner||!completedMatchSummary||completedMatchSummary.kind!=='king'||match)return;kingStart();}
function kingSkipFromSummary(){kingSkip();}
function kingAbortFromSummary(){kingAbort();}
// Gemeinsame Berechnung fuer Endstatistik und Live-Ansicht.
function matchStatisticRows(g,live=false){
 const a=g.sides[0],b=g.sides[1];
 const avg=(s,opp)=>s.turns>0?((10-Number(opp.remaining??opp.cups?.length??0))/s.turns).toFixed(2):'–';
 const val=(s,k)=>Number(s[k]||0);
 const rows=[
 ['AVG',avg(a,b),avg(b,a)],['Geworfene Bälle',val(a,'shots'),val(b,'shots')],['Treffer',val(a,'hits'),val(b,'hits')],
 ['Trefferquote',formatPct(a.hits,a.shots),formatPct(b.hits,b.shots)],
 ...(val(a,'trickAttempts')+val(b,'trickAttempts')>0?[
 ['Trickshot-Versuche',val(a,'trickAttempts'),val(b,'trickAttempts')],['Trickshot-Treffer',val(a,'trickHits'),val(b,'trickHits')],
 ['Trickshot-Trefferquote',formatPct(a.trickHits,a.trickAttempts),formatPct(b.trickHits,b.trickAttempts)]]:[]),
 ['Finishversuche',val(a,'finishAttempts'),val(b,'finishAttempts')],['Erfolgreiche Finishes',val(a,'finishHits'),val(b,'finishHits')],
 ['Finishquote',formatPct(a.finishHits,a.finishAttempts),formatPct(b.finishHits,b.finishAttempts)],
 ['Normale Finishes',val(a,'normalFinishes'),val(b,'normalFinishes')],['Kombifinishes',val(a,'comboFinishes'),val(b,'comboFinishes')],['Bombenfinishes',val(a,'bombFinishes'),val(b,'bombFinishes')],['Death-Cup-Finishes',val(a,'deathCupFinishes'),val(b,'deathCupFinishes')],['Island-Finishes',val(a,'islandFinishes'),val(b,'islandFinishes')],
 ['Bomben',val(a,'bombs'),val(b,'bombs')],['Kombinationen',val(a,'combos'),val(b,'combos')],
 ...(val(a,'islandAttempts')+val(b,'islandAttempts')>0?[
 ['Island-Versuche',val(a,'islandAttempts'),val(b,'islandAttempts')],['Island-Treffer',val(a,'islandHits'),val(b,'islandHits')],
 ['Island-Trefferquote',formatPct(a.islandHits,a.islandAttempts),formatPct(b.islandHits,b.islandAttempts)]]:[])
 ];
 const finishTypes=['Normale Finishes','Kombifinishes','Bombenfinishes','Death-Cup-Finishes','Island-Finishes'];
 return rows.filter(([label,x,y])=>live?!['Finishversuche','Erfolgreiche Finishes','Finishquote',...finishTypes].includes(label):!finishTypes.includes(label)||Number(x)>0||Number(y)>0);
}
function matchDuration(ms){
 const seconds=Math.max(0,Math.floor((Number(ms)||0)/1000));
 return `${String(Math.floor(seconds/60)).padStart(2,'0')}:${String(seconds%60).padStart(2,'0')}`;
}
setInterval(()=>{
 const el=document.getElementById('live-match-duration');
 const active=match||(view==='spectator'?watchRow?.state:null);if(el&&active&&liveStatsOpen)el.textContent=matchDuration((active.endedAt||Date.now())-active.startedAt);
},1000);
let liveStatsOpen=false;
function openLiveStats(){if(!match)return;liveStatsOpen=true;render();}
function closeLiveStats(){liveStatsOpen=false;render();}
function liveStatsMarkup(){
 if(!match||!liveStatsOpen)return '';
 // Die aktuelle Aufnahme zählt erst mit dem ersten regulären Ball (0,5),
 // mit dem zweiten Ball vollständig (1,0). Bonuswürfe erhöhen sie nicht.
 // Vor dem ersten Wurf bleibt der AVG der abgeschlossenen Aufnahmen erhalten.
 const sides=match.sides.map((s,i)=>{
  if(i!==match.turn)return {...s};
  const regularThrows=Math.max(0,s.shots-(Number.isFinite(match.turnStartShots)?match.turnStartShots:s.shots-match.round.length));
  return {...s,turns:Math.max(0,s.turns-1)+Math.min(regularThrows,2)*0.5};
 });
 const g={a:match.a,b:match.b,sides,kind:match.kind,difficulty:match.difficulty};
 const rows=matchStatisticRows(g,true);
 const scoreA=Number(match.sides[0].remaining??match.sides[0].cups.length);
 const scoreB=Number(match.sides[1].remaining??match.sides[1].cups.length);
 return `<div class="live-stats-backdrop" role="presentation" onclick="closeLiveStats()"><section class="live-stats-dialog" role="dialog" aria-modal="true" aria-label="Live-Matchstatistik" onclick="event.stopPropagation()"><div class="live-stats-heading"><h2>📊 Match-Statistik</h2><span class="live-match-duration" id="live-match-duration">${matchDuration((match.endedAt||Date.now())-match.startedAt)}</span><span class="live-stats-badge"><span class="live-stats-dot"></span>LIVE</span><button class="live-stats-close" onclick="closeLiveStats()" aria-label="Statistik schliessen">✕</button></div><div class="live-stats-scroll"><table class="table live-stats-table"><thead><tr><th class="live-stats-player ${match.turn===0?'is-throwing blue':''}">${avatar(g.a)}<span>${esc(name(g.a))}${comDifficultyLabel(g,g.a)}</span></th><th class="live-stats-score">${scoreA} : ${scoreB}</th><th class="live-stats-player ${match.turn===1?'is-throwing red':''}">${avatar(g.b)}<span>${esc(name(g.b))}${comDifficultyLabel(g,g.b)}</span></th></tr></thead><tbody>${rows.map(([label,x,y])=>`<tr><td><strong>${esc(x)}</strong></td><td>${esc(label)}</td><td><strong>${esc(y)}</strong></td></tr>`).join('')}</tbody></table></div></section></div>`;
}
function matchSummaryPage(){
 const g=completedMatchSummary;if(!g)return `<div class="panel">Keine Spielzusammenfassung vorhanden.</div>${btn('Zum Menü',"go('home')")}`;
 const a=g.sides[0],b=g.sides[1];
 const duration=archiveDuration(g);
 const rows=matchStatisticRows(g);
 const scoreA=Number(a.remaining||0),scoreB=Number(b.remaining||0);
 return `<div class="section"><h2>📊 Match-Statistik</h2><p class="muted">🏆 ${esc(name(g.winner))} hat gewonnen!</p>${g.kind==='league'&&g.ref?.night===16?`<p class="muted">${plFinalGameLabel(g)}</p>`:''}${archiveReturn&&g.date?`<p class="muted">${esc(new Date(g.date).toLocaleString('de-CH',{day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit'}))}</p>`:''}${duration!=null?`<p class="muted">⏱️ Spielzeit: ${matchDuration(duration)}</p>`:''}${archiveReturn&&g.sides.some(s=>s.turns==null||s.finishAttempts==null)?'<p class="muted">Älteres Match: Nicht alle Detailwerte wurden erfasst.</p>':''}</div><div class="panel"><div class="table-wrap"><table class="table" style="width:100%;table-layout:fixed;text-align:center"><thead><tr><th class="summary-player" style="width:30%;overflow-wrap:anywhere">${avatar(g.a)}<span>${esc(name(g.a))}${comDifficultyLabel(g,g.a)}</span></th><th style="width:40%;font-size:1.5em;white-space:nowrap">${scoreA} : ${scoreB}</th><th class="summary-player" style="width:30%;overflow-wrap:anywhere">${avatar(g.b)}<span>${esc(name(g.b))}${comDifficultyLabel(g,g.b)}</span></th></tr></thead><tbody>${rows.map(([label,x,y])=>`<tr><td><strong>${esc(x)}</strong></td><td style="font-size:.85em">${esc(label)}</td><td><strong>${esc(y)}</strong></td></tr>`).join('')}</tbody></table></div></div><div style="margin:20px 0;text-align:center">${g.kind==='king'&&kot&&!archiveReturn?kot.winner?`<h3>👑 ${esc(name(kot.winner))} ist King of the Table!</h3>${btn('✓ Turnier beenden','closeMatchSummary()')}`:`<p><strong>Nächstes Match: ${esc(name(kot.current[0]))} gegen ${esc(name(kot.current[1]))}</strong></p><div class="row" style="justify-content:center;gap:10px;flex-wrap:wrap">${btn('▶ Nächstes Match starten','kingNextMatch()')}${btn('⏭ Spieler überspringen','kingSkipFromSummary()','secondary')}</div>${kingBetweenControls()}`:btn('✓ Statistik schliessen','closeMatchSummary()')}</div>${g.kind==='king'&&!archiveReturn?kingManagementMarkup():''}`;
}
function league(){archiveLeagueId=null;if(!plLoaded&&!plLoading&&!plError)setTimeout(()=>loadPlOnline(),0);const l=db.leagues.filter(x=>x.online).find(x=>!x.closed);return (plError?`<div class="notice">Online-Fehler: ${esc(plError)} ${btn('Erneut versuchen','refreshPlOnline()','secondary')}</div>`:plLoading?'<p class="muted">Premier League wird geladen …</p>':'')+ `<div class="section row between"><h2>🏆 Premier League</h2></div>${!l?`<div class="panel"><h3>Keine aktive Saison</h3><p class="muted">15 Nights und Finalabend.</p>${visibleRole()==='admin'?btn('Saison erstellen','createLeagueForm()'):''}</div>`:leagueDetail(l)}<div class="section"><h2>Saisonarchiv</h2></div>${db.leagues.filter(x=>x.online&&x.closed).map(x=>`<div class="panel"><strong>${esc(x.title)}</strong> ${btn('Ansehen',`showArchived('${x.id}')`,'secondary')}</div>`).join('')||'<p class="muted">Noch keine abgeschlossenen Saisons.</p>'}`}
function createLeagueForm(){if(visibleRole()!=='admin')return showAppAlert('Nur der Administrator kann eine Saison erstellen.');if(db.leagues.some(l=>l.online&&!l.closed))return showAppAlert('Es läuft bereits eine Saison.');renderLeagueForm()}
function renderLeagueForm(){
 const ps=db.players.filter(p=>p.onlineId&&!p.isDeleted);
 const choices=ps.map(p=>`<option value="${esc(p.id)}">${esc(p.name)}</option>`).join('');
 document.getElementById('app').innerHTML=`<div class="shell">${header()}<div class="panel"><h2>Neue Premier League</h2><div class="field"><label>Saisonname</label><input id="seasonName" value="Premier League ${new Date().getFullYear()}"></div>${[0,1,2,3].map(i=>`<div class="field"><label>Spieler ${i+1}</label><select id="slot${i}"><option value="">Bitte wählen</option>${choices}</select></div>`).join('')}${btn('Saison starten','createPlOnline()')} ${btn('Abbrechen',"go('league')",'secondary')}</div></div>`;
}
function createLeague(){
 if(!isAdmin()||activeLeague())return;
 const participants=[0,1,2,3].map(i=>document.getElementById('slot'+i)?.value);
 if(participants.some(x=>!x)||new Set(participants).size!==4)return showAppAlert('Vier verschiedene registrierte Spieler auswählen.');
 if(participants.some(pid=>!player(pid)||player(pid).isDeleted))return showAppAlert('Ungültiger Spieler.');
 const title=document.getElementById('seasonName').value.trim()||'Premier League';
 db.leagues.push({id:id(),title,participants,created:new Date().toISOString(),games:[],closed:false});save();go('league');
}
const PL_PAIRS=[[[0,1],[2,3]],[[0,2],[1,3]],[[0,3],[1,2]]];
function plPairs(l,n){return PL_PAIRS[(n-1)%3].map(pair=>pair.map(i=>l.participants[i]));}
function plGame(l,n,stage,gameNo=1){return nightGames(l,n).find(g=>g.ref?.stage===stage&&(g.ref.gameNo||1)===gameNo)}
function plFinalPair(l,stage){
 const old=l.finalBestOf===1?plGame(l,16,stage):null;if(old)return [old.a,old.b];
 const seeds=l.finalSeeds||leagueStandings(l).map(x=>x.pid);
 return stage==='final16'?seeds.slice(0,2):stage==='third'?seeds.slice(2,4):[];
}
function plFinalSeries(l,stage){
 const pair=plFinalPair(l,stage),games=nightGames(l,16).filter(g=>g.ref.stage===stage).sort((a,b)=>(a.ref.gameNo||1)-(b.ref.gameNo||1));
 const needed=l.finalBestOf===3?2:1;
 const wins=pair.map(pid=>games.filter(g=>g.winner===pid).length);
 // Historical seasons may have been seeded under older ranking rules.
 const winner=games.find(g=>games.filter(x=>x.winner===g.winner).length>=needed)?.winner||null;
 return {pair,games,wins,winner,needed};
}
function plNextFinal(l){
 if(l.finalBestOf!==3)return null;
 for(let gameNo=1;gameNo<=3;gameNo++)for(const stage of ['third','final16']){
  if(!plFinalSeries(l,stage).winner&&!plGame(l,16,stage,gameNo))return {stage,gameNo};
 }
 return null;
}
function plFinalGameLabel(g){return (g.ref.stage==='third'?'Kleines Finale':'Grosses Finale')+' · Spiel '+(g.ref.gameNo||1)}

function plCurrentNight(l){for(let n=1;n<=15;n++)if(!nightResult(l,n))return n;return 16;}
function plResultLine(g){if(g.forfait)return `<span class="badge">Forfait · ${esc(name(g.winner===g.a?g.b:g.a))} abwesend · Sieger: ${esc(name(g.winner))}</span>${visibleRole()==='admin'?btn('Forfait rückgängig',`plUndoForfait('${g.id}')`,'secondary'):''}`;const w=g.winner===g.a?0:1,loser=1-w;return `<button class="btn secondary" onclick="openPlArchive('${g.id}')">🔒 ${esc(name(g.winner))} ${g.sides[w].remaining}:0 ${esc(name(loser===0?g.a:g.b))} · 📊</button>`;}
function startPlGame(lid,n,stage,a,b,gameNo=1){
 const l=db.leagues.find(x=>x.id===lid);
 if(!l||!l.online||l.closed||plCurrentNight(l)!==n||plGame(l,n,stage,gameNo))return showAppAlert('Diese Begegnung ist gesperrt.');
 if(!onlineUserId||!l.participants.some(p=>plOnlineId(p)===onlineUserId))return showAntiCheat();
 if(n<=15){
  const pairs=plPairs(l,n);
  if(stage==='semi1'||stage==='semi2'){
   const expected=pairs[stage==='semi1'?0:1];
   if(a!==expected[0]||b!==expected[1])return;
  }else if(stage==='final'){
   const x=plGame(l,n,'semi1'),y=plGame(l,n,'semi2');
   if(!x||!y||a!==x.winner||b!==y.winner)return;
  }else return;
 }else{
  if(![1,3].includes(l.finalBestOf))return showAppAlert('Bitte zuerst das Datenbank-Update installieren.');
  const expected=plFinalPair(l,stage);
  if(a!==expected[0]||b!==expected[1])return;
  if(l.finalBestOf===3){const next=plNextFinal(l);if(!next||next.stage!==stage||next.gameNo!==gameNo)return showAppAlert('Diese Begegnung ist noch gesperrt.');}
  else if(gameNo!==1)return;
  // Höher platzierter Spieler beginnt Spiel 1 und 3, tieferer Spiel 2. Anwurf = ROT.
  const starter=gameNo===2?b:a,other=starter===a?b:a;
  beginMatch(other,starter,'league',{league:lid,night:n,stage,gameNo,starter},0,1);return;
 }
 startMatch(a,b,'league',{league:lid,night:n,stage});
}
function leagueGames(l){return l.games.map(i=>db.games.find(g=>g.id===i)).filter(Boolean)}
function nightGames(l,n){return leagueGames(l).filter(g=>g.ref?.night===n)}
function nightResult(l,n){const gs=nightGames(l,n),final=gs.find(g=>g.ref.stage==='final');return final?{winner:final.winner,runner:final.a===final.winner?final.b:final.a}:null}
function leagueStandings(l,includeFinals=false){const ps=l.participants.map(pid=>({pid,points:0,nights:0,diff:0,bombs:0,combos:0,wins:0,losses:0,shots:0,hits:0,turns:0,cups:0,trickAttempts:0,trickHits:0,islandAttempts:0,islandHits:0,finishAttempts:0,finishHits:0}));for(let n=1;n<=15;n++){const result=nightResult(l,n);if(result){ps.find(x=>x.pid===result.winner).points+=5;ps.find(x=>x.pid===result.winner).nights++;ps.find(x=>x.pid===result.runner).points+=2}}for(const g of leagueGames(l)){if(g.forfait||(!includeFinals&&g.ref?.night===16))continue;for(let i=0;i<2;i++){const pid=i===0?g.a:g.b,x=ps.find(p=>p.pid===pid);if(!x)continue;const side=g.sides[i],opp=g.sides[1-i];x.diff+=side.remaining-opp.remaining;x.bombs+=Number(side.bombs)||0;x.combos+=Number(side.combos)||0;x.shots+=Number(side.shots)||0;x.hits+=Number(side.hits)||0;x.turns+=Number(side.turns)||0;x.cups+=10-(Number(opp.remaining)||0);
 for(const k of ['trickAttempts','trickHits','islandAttempts','islandHits','finishAttempts','finishHits'])x[k]+=Number(side[k])||0;if(g.winner===pid)x.wins++;else x.losses++}}return ps.sort((a,b)=>{if(l.finalSeeds?.length===4)return l.finalSeeds.indexOf(a.pid)-l.finalSeeds.indexOf(b.pid);return b.points-a.points||b.nights-a.nights||b.diff-a.diff||b.bombs-a.bombs})}
function leagueDetail(l){const standings=leagueStandings(l);const next=plCurrentNight(l);const done=nightGames(l,Math.min(next,16));return `<div class="hero"><div class="eyebrow">Saison ${esc(l.title)}</div><h1>${l.closed?'Saison abgeschlossen':`Night ${next<=15?next:'16 · Finalabend'}`}</h1><p>${esc(l.participants.map(name).join(' · '))}</p></div><div class="panel"><h3>Rangliste · reguläre Saison</h3>${standingsTable(standings)}</div>${!l.closed?`<div class="panel"><h3>${next<=15?`Night ${next} · Halbfinals & Finale`:'Night 16 · Finalabend'}</h3>${next<=15?regularNight(l,next):finalNight(l)}</div>`:`<div class="panel"><h3>Finalabend</h3>${finalNight(l)}</div>`}<div class="panel"><h3>Alle Spielabende</h3>${Array.from({length:16},(_,i)=>{const gs=nightGames(l,i+1);return gs.length?`<details><summary>${i===15?'Finalabend':`Night ${i+1}`} · ${gs.length} Spiele</summary>${gs.map(g=>`<div>${i===15?`<p class="muted">${plFinalGameLabel(g)}</p>`:''}<p>${plResultLine(g)}</p></div>`).join('')}</details>`:''}).join('')||'<p class="muted">Noch keine Spiele erfasst.</p>'}</div>`}
function plPlayerDetail(lid,pid){
 const l=db.leagues.find(x=>x.id===lid&&x.online);if(!l||!l.participants.includes(pid))return showAppAlert('Spieler nicht in dieser Saison.');
 ui.plDetail={lid,pid};
 if(view==='stats')window.history.replaceState({ruefnerView:'stats'},'','#stats');
 window.history.pushState({ruefnerView:'plPlayerDetail',plDetail:{lid,pid}},'','#plPlayerDetail');
 view='plPlayerDetail';render();
}
function plPlayerStats(){
 const {lid,pid}=ui.plDetail||{},l=db.leagues.find(x=>x.id===lid&&x.online);
 if(!l)return '<div class="notice">Saison nicht gefunden.</div>';
 const x=leagueStandings(l,true).find(x=>x.pid===pid);if(!x)return '<div class="notice">Spieler nicht gefunden.</div>';
 const p=player(pid),games=leagueGames(l).filter(g=>!g.forfait&&(g.a===pid||g.b===pid));
 let bestWin=null,bestLoss=null,turns=0,cups=0,normalFinishes=0,comboFinishes=0,bombFinishes=0,deathCupFinishes=0,islandFinishes=0;
 for(const g of games){
  const isA=g.a===pid,side=g.sides[isA?0:1],opp=g.sides[isA?1:0],t=Number(side?.turns)||0;
  normalFinishes+=Number(side?.normalFinishes)||0;comboFinishes+=Number(side?.comboFinishes)||0;bombFinishes+=Number(side?.bombFinishes)||0;deathCupFinishes+=Number(side?.deathCupFinishes)||0;islandFinishes+=Number(side?.islandFinishes)||0;
  if(t>0){const c=10-(Number(opp?.remaining)||0),avg=c/t;
   turns+=t;cups+=c;
   const r={avg,opponent:name(isA?g.b:g.a),date:g.date};
   if(g.winner===pid){if(!bestWin||avg>bestWin.avg)bestWin=r;}
   else if(!bestLoss||avg>bestLoss.avg)bestLoss=r;
  }
 }
 const row=(a,b)=>`<tr><td>${esc(a)}</td><td><strong>${esc(String(b))}</strong></td></tr>`;
 const card=(title,items,open=false)=>`<details class="panel" ${open?'open':''}><summary><strong>${title}</strong></summary><div class="table-wrap"><table class="table"><tbody>${items}</tbody></table></div></details>`;
 const rec=r=>r?`${r.avg.toFixed(2)} · gegen ${esc(r.opponent)} · ${new Date(r.date).toLocaleDateString('de-CH')}`:'–';
 const diff=(x.diff>0?'+':'')+x.diff;
 const me=db.players.find(p=>p.onlineId===onlineUserId);
 const myPid=me?.id;
 const versus=myPid&&myPid!==pid?games.filter(g=>g.a===myPid||g.b===myPid):[];
 const myWins=versus.filter(g=>g.winner===myPid).length;
 const duel=myPid&&myPid!==pid?card('⚔️ Direktvergleich · Du gegen '+esc(name(pid)),
  row('Spiele gegeneinander',versus.length)+row('Deine Siege',myWins)+row('Deine Niederlagen',versus.length-myWins)+row('Deine Siegquote',formatPct(myWins,versus.length)),true):'';
 return `<div class="stats-back-row">${btn('← Zur Statistik',"go('stats')",'secondary')}</div><div class="section player-stats-intro"><h2 class="player-stats-heading">${p?`<button class="stats-avatar-zoom" onclick="openStatsPhoto('${p.id}')" aria-label="Profilbild vergrössern">${avatar(p.id)}</button>`:''}<span>${esc(name(pid))}</span></h2>${p?.status?`<p class="player-stats-status">${esc(p.status)}</p>`:''}<p class="muted">${esc(l.title)} · ${x.points} Punkte · ${x.nights} gewonnene Nights</p></div>`+duel+
 card('🏆 Premier League',row('Punkte',x.points)+row('Gewonnene Nights',x.nights)+row('Spiele',x.wins+x.losses)+row('Siege',x.wins)+row('Niederlagen',x.losses),true)+
 card('🏆 Average',row('Gesamt-AVG',formatAvg(cups,turns))+row('Höchster Winning-AVG',rec(bestWin))+row('Höchster Losing-AVG',rec(bestLoss)),true)+
 card('🎯 Wurfstatistik',row('Geworfene Bälle',x.shots)+row('Treffer',x.hits)+row('Trefferquote',formatPct(x.hits,x.shots))+row('Trickshot-Versuche',x.trickAttempts)+row('Trickshot-Trefferquote',formatPct(x.trickHits,x.trickAttempts)))+
 card('🏁 Finishstatistik',row('Finishversuche',x.finishAttempts)+row('Erfolgreiche Finishes',x.finishHits)+row('Finishquote',formatPct(x.finishHits,x.finishAttempts))+row('Normale Finishes',normalFinishes)+row('Kombifinishes',comboFinishes)+row('Bombenfinishes',bombFinishes)+row('Death-Cup-Finishes',deathCupFinishes)+row('Island-Finishes',islandFinishes))+
 card('💣 Spezialstatistik',row('Bomben',x.bombs)+row('Kombinationen',x.combos)+row('Island-Versuche',x.islandAttempts)+row('Island-Treffer',x.islandHits)+row('Island-Trefferquote',formatPct(x.islandHits,x.islandAttempts))+row('Becherdifferenz',diff));
}
function standingsTable(rows,detailLeague=null){return `<style>
/* PL tables have SIX columns, unlike the four-column player stats. */
.pl-standings{width:100%;table-layout:fixed;border-collapse:collapse}
.pl-standings th:first-child,.pl-standings td:first-child{width:7%;text-align:left}
.pl-standings th:nth-child(2),.pl-standings td:nth-child(2){width:35%;text-align:left}
.pl-standings th:nth-child(n+3),.pl-standings td:nth-child(n+3){width:14.5%;text-align:center}
.pl-standings td,.pl-standings th{padding:9px 4px}
.pl-standings .pl-player-label{cursor:default;pointer-events:none;user-select:text}.pl-standings .stats-player-link,.pl-standings .pl-player-label{display:flex;gap:7px;align-items:center;max-width:100%;min-width:0;width:100%;}
.pl-standings .stats-player-link .avatar,.pl-standings .pl-player-label .avatar{width:30px;height:30px;flex:0 0 30px}
.pl-standings .stats-player-link span:last-child,.pl-standings .pl-player-label span:last-child{display:block;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;overflow-wrap:normal}
@media(max-width:520px){
 .pl-standings th,.pl-standings td{padding:8px 2px;font-size:11px}
 .pl-standings th:first-child,.pl-standings td:first-child{width:6%}
 .pl-standings th:nth-child(2),.pl-standings td:nth-child(2){width:34%}
 .pl-standings th:nth-child(n+3),.pl-standings td:nth-child(n+3){width:15%}
 .pl-standings .stats-player-link,.pl-standings .pl-player-label{gap:4px;font-size:11px}
 .pl-standings .stats-player-link .avatar,.pl-standings .pl-player-label .avatar{width:23px;height:23px;flex-basis:23px}
}
</style><div class="table-wrap"><table class="table compact-stats pl-standings"><thead><tr><th>#</th><th>Spieler</th><th>Pkt.</th><th>Nights</th><th>+/-</th><th>💣</th></tr></thead><tbody>${rows.map((x,i)=>`<tr><td>${i+1}</td><td>${detailLeague?`<button class="stats-player-link" onclick="plPlayerDetail('${detailLeague.id}','${x.pid}')">${avatar(x.pid)}<span>${esc(name(x.pid))}</span></button>`:`<span class="pl-player-label">${avatar(x.pid)}<span>${esc(name(x.pid))}</span></span>`}</td><td><strong>${x.points}</strong></td><td>${x.nights}</td><td>${x.diff>0?'+':''}${x.diff}</td><td>${x.bombs}</td></tr>`).join('')}</tbody></table></div>`}
function plForfaitButton(l,n,stage,a,b){
 return btn('Forfait',`plChooseForfait('${l.id}',${n},'${stage}','${a}','${b}')`,'secondary');
}
function plChooseForfait(lid,n,stage,a,b){
 if(plSaving)return;
 const l=db.leagues.find(x=>x.id===lid);
 if(!l||l.closed||plCurrentNight(l)!==n||plGame(l,n,stage))return showAppAlert('Begegnung gesperrt.');
 if(!onlineUserId||!l.participants.some(p=>plOnlineId(p)===onlineUserId))return showAntiCheat();
 document.getElementById('app').innerHTML=`<div class="shell">${header()}<div class="panel"><h2>Forfait</h2><p>Wer gibt Forfait?</p>${[a,b].map(pid=>btn(esc(name(pid)),`plConfirmForfait('${lid}',${n},'${stage}','${a}','${b}','${pid}')`,'secondary')).join('')} ${btn('Abbrechen',"go('league')",'secondary')}</div></div>`;
}
function plConfirmForfait(lid,n,stage,a,b,loser){
 showAppConfirm(`${name(loser)} gibt Forfait. ${name(loser===a?b:a)} gewinnt ohne persönliche Statistik. Bestätigen?`,()=>plSaveForfait(lid,n,stage,a,b,loser));
}
async function plSaveForfait(lid,n,stage,a,b,loser){
 if(plSaving)return;
 const l=db.leagues.find(x=>x.id===lid);
 if(!l||l.closed||plCurrentNight(l)!==n||plGame(l,n,stage))return showAppAlert('Begegnung gesperrt.');
 if(!onlineUserId||!l.participants.some(p=>plOnlineId(p)===onlineUserId))return showAntiCheat();
 plSaving=true;
 try{
 const {client}=await cloudUser();
 const {error}=await client.rpc('ruefner_pl_record_forfait',{p_season:lid,p_night:n,p_stage:stage,p_a:plOnlineId(a),p_b:plOnlineId(b),p_winner:plOnlineId(loser===a?b:a)});
 if(error)throw error;plLoaded=false;await loadPlOnline(true);go('league');
 }catch(e){showAppAlert('Forfait konnte nicht gespeichert werden: '+(e.message||e));}finally{plSaving=false;}
}
function plUndoForfait(gid){
 if(visibleRole()!=='admin'||plSaving)return;
 showAppConfirm('Forfait rückgängig machen? Nur möglich, solange keine abhängige Begegnung gespielt wurde.',async()=>{
 if(plSaving)return;plSaving=true;
 try{const {client}=await cloudUser();const {error}=await client.rpc('ruefner_pl_undo_forfait',{p_match:gid});if(error)throw error;plLoaded=false;await loadPlOnline(true);go('league');}catch(e){showAppAlert('Rückgängig fehlgeschlagen: '+(e.message||e));}finally{plSaving=false;}
 });
}
function regularNight(l,n){
 const pairs=plPairs(l,n);
 const semi=pairs.map((pair,i)=>{
  const stage='semi'+(i+1),g=plGame(l,n,stage);
  return `<div class="panel"><strong>Halbfinale ${i+1}</strong><p>${esc(name(pair[0]))} – ${esc(name(pair[1]))}</p>${g?plResultLine(g):btn('Spielen',`startPlGame('${l.id}',${n},'${stage}','${pair[0]}','${pair[1]}')`)+plForfaitButton(l,n,stage,...pair)}</div>`;
 }).join('');
 const a=plGame(l,n,'semi1'),b=plGame(l,n,'semi2'),fin=plGame(l,n,'final');
 return semi+`<div class="panel"><strong>Finale</strong><p>${a&&b?esc(name(a.winner))+' – '+esc(name(b.winner)):'Wartet auf beide Halbfinals'}</p>${fin?plResultLine(fin):a&&b?btn('Finale spielen',`startPlGame('${l.id}',${n},'final','${a.winner}','${b.winner}')`)+plForfaitButton(l,n,'final',a.winner,b.winner):'<span class="muted">Gesperrt</span>'}</div>`;
}
// Final placings are derived from the actual completed final series, never from
// the regular-season standings. Keep the symbols together for the January icon update.
const PL_FINAL_MEDALS=['🥇','🥈','🥉',''];
function plFinalRankLabel(rank){
 const medal=PL_FINAL_MEDALS[rank-1];
 return (medal?`<span aria-hidden="true">${medal}</span> `:'')+'Platz '+rank;
}
function plFinalPairPlacements(l,stage){
 const series=plFinalSeries(l,stage),winner=series.winner;
 if(!winner)return null;
 const decidingGame=series.games.find(g=>g.winner===winner&&(g.a===winner||g.b===winner));
 if(!decidingGame)return null;
 const loser=decidingGame.a===winner?decidingGame.b:decidingGame.a;
 if(!loser||winner===loser||!l.participants.includes(winner)||!l.participants.includes(loser))return null;
 // Be robust to historic seeds and reversed playing sides, but don't guess
 // a placement if the saved games disagree on the participants.
 if(!series.games.every(g=>(g.a===winner&&g.b===loser)||(g.a===loser&&g.b===winner)))return null;
 return [winner,loser];
}
function plFinalPlacements(l){
 const grand=plFinalPairPlacements(l,'final16'),small=plFinalPairPlacements(l,'third');
 if(!grand||!small)return null;
 const ranks=[...grand,...small];
 return new Set(ranks).size===4?ranks:null;
}
function plFinalPlacementsMarkup(ranks){
 if(!ranks)return '';
 return `<div class="panel"><h3>Finalergebnis</h3><div class="table-wrap"><table class="table" style="width:100%"><thead><tr><th style="text-align:left">Platz</th><th style="text-align:left">Spieler</th></tr></thead><tbody>${ranks.map((pid,i)=>`<tr><td style="white-space:nowrap;text-align:left;font-weight:700">${plFinalRankLabel(i+1)}</td><td style="text-align:left;overflow-wrap:anywhere"><strong>${esc(name(pid))}</strong></td></tr>`).join('')}</tbody></table></div></div>`;
}
function finalNight(l){
 if(l.finalBestOf==null)return '<div class="notice">Das Datenbank-Update für den Finalabend muss zuerst installiert werden.</div>';
 const bo3=l.finalBestOf===3,next=plNextFinal(l),ranks=plFinalPlacements(l);
 const label=stage=>stage==='third'?'Kleines Finale':'Grosses Finale';
 const intro=bo3?`<div class="pl-final-intro"><strong>Best of 3 · 2 Siege zum Seriensieg</strong>${next?`<p>Als Nächstes: ${label(next.stage)} · Spiel ${next.gameNo}</p>`:''}</div>`:'';
 return plFinalPlacementsMarkup(ranks)+intro+['third','final16'].map(stage=>{
  const series=plFinalSeries(l,stage),[a,b]=series.pair;
  const placements=plFinalPairPlacements(l,stage),firstRank=stage==='final16'?1:3;
  const result=ranks?'':placements?placements.map((pid,i)=>`<p class="pl-final-winner">${plFinalRankLabel(firstRank+i)}: ${esc(name(pid))}</p>`).join(''):series.winner?`<p class="pl-final-winner">Sieger: ${esc(name(series.winner))}</p>`:'';
  const games=Array.from({length:bo3?3:1},(_,i)=>{
   const gameNo=i+1,g=plGame(l,16,stage,gameNo),starter=gameNo===2?b:a;
   const playable=!l.closed&&(!bo3||(next?.stage===stage&&next.gameNo===gameNo));
   const status=g?plResultLine(g):series.winner?'<span class="muted">Entfällt</span>':playable?btn('Spielen',`startPlGame('${l.id}',16,'${stage}','${a}','${b}',${gameNo})`):'<span class="muted">🔒 Gesperrt</span>';
   return `<div class="pl-final-game">${bo3?`<div><strong>Spiel ${gameNo}</strong>${g||series.winner?'':`<span class="muted"> · Anwurf: ${esc(name(starter))}</span>`}</div>`:''}${status}</div>`;
  }).join('');
  return `<div class="panel pl-final-series"><h3>${label(stage)}</h3>${bo3?`<div class="pl-final-score"><span>${esc(name(a))}</span><strong>${series.wins[0]} : ${series.wins[1]}</strong><span>${esc(name(b))}</span></div>`:`<p>${esc(name(a))} – ${esc(name(b))}</p>`}${result}${games}</div>`;
 }).join('');
}
function champion(l){return plFinalSeries(l,'final16').winner}
function plDeleteSeasonConfirm(lid){
 if(visibleRole()!=='admin')return;
 const l=db.leagues.find(x=>x.id===lid&&x.online);if(!l)return;
 showAppConfirm(`Saison "${l.title}" und alle ihre Premier-League-Ergebnisse endgültig löschen? Freundschaftsspiele bleiben erhalten.`,()=>plDeleteSeason(lid));
}
async function plDeleteSeason(lid){
 try{
  const {client}=await cloudUser();
  const {error}=await client.rpc('ruefner_pl_delete_season',{p_season:lid});
  if(error)throw error;
  plLoaded=false;await loadPlOnline(true);go('league');
 }catch(e){showAppAlert('Saison konnte nicht gelöscht werden: '+(e.message||e));}
}
function plEditMatch(gid){
 if(visibleRole()!=='admin')return;
 const g=db.games.find(x=>x.id===gid&&x.kind==='league');if(!g||g.forfait)return;
 const l=db.leagues.find(x=>x.id===g.ref.league);if(!l)return;
 const finalAlreadyPlayed=g.ref.stage.startsWith('semi')&&!!plGame(l,g.ref.night,'final');
 const winnerChoices=[g.a,g.b].map(pid=>`<option value="${esc(pid)}" ${g.winner===pid?'selected':''}>${esc(name(pid))}</option>`).join('');
 const fields=['remaining','shots','hits','turns','bombs','combos','trickAttempts','trickHits','islandAttempts','islandHits','finishAttempts','finishHits','normalFinishes','comboFinishes','bombFinishes','deathCupFinishes','islandFinishes'];
 const inputs=g.sides.map((side,i)=>`<div class="panel"><h3>${esc(name(i===0?g.a:g.b))}</h3>${fields.map(k=>`<div class="field"><label>${k==='deathCupFinishes'?'Death-Cup-Finishes':esc(k)}</label><input type="number" min="0" step="${k==='turns'?0.5:1}" max="${k==='remaining'?10:9999}" id="pl_${i}_${k}" value="${Number(side[k])||0}"></div>`).join('')}</div>`).join('');
 ui.plEdit=gid;
 document.getElementById('app').innerHTML=`<div class="shell">${header()}<h2>PL-Begegnung bearbeiten <small style="font-size:12px;color:#8fb6c5">V40</small></h2><p>${esc(l.title)} · Night ${g.ref.night}</p><div class="panel"><label>Sieger</label><select id="pl_winner" ${finalAlreadyPlayed?'disabled':''}>${winnerChoices}</select>${finalAlreadyPlayed?'<p class="muted">Nach einem gespielten Finale kann der Halbfinalsieger nicht geändert werden.</p>':''}</div>${inputs}${btn('Änderungen speichern',`plSaveMatchEdit('${gid}')`)} ${btn('Abbrechen',"go('league')",'secondary')}</div>`;
}
async function plSaveMatchEdit(gid){
 if(visibleRole()!=='admin')return;
 const g=db.games.find(x=>x.id===gid&&x.kind==='league');if(!g||g.forfait)return;
 const fields=['remaining','shots','hits','turns','bombs','combos','trickAttempts','trickHits','islandAttempts','islandHits','finishAttempts','finishHits','normalFinishes','comboFinishes','bombFinishes','deathCupFinishes','islandFinishes'];
 const sides=g.sides.map((side,i)=>({...side,...Object.fromEntries(fields.map(k=>[k,Number(document.getElementById('pl_'+i+'_'+k)?.value)]))}));
 if(sides.some(x=>fields.some(k=>!(k==='turns'?Number.isInteger(x[k]*2):Number.isInteger(x[k]))||x[k]<0||x[k]>(k==='remaining'?10:9999))))return showAppAlert('Ungültige Statistikwerte.');
 if(sides.some(x=>x.hits>x.shots||x.islandHits>x.islandAttempts||x.trickHits>x.trickAttempts||x.finishHits>x.finishAttempts))return showAppAlert('Treffer dürfen Versuche nicht übersteigen.');
 const winner=document.getElementById('pl_winner').value;
 const wi=winner===g.a?0:1;
 if(sides[wi].remaining<1||sides[1-wi].remaining!==0)return showAppAlert('Der Gewinner muss mindestens einen Becher und der Verlierer null Becher haben.');
 try{
  const {client}=await cloudUser();
  const {error}=await client.rpc('ruefner_pl_edit_match',{p_match:gid,p_winner:plOnlineId(winner),p_side_a:sides[0],p_side_b:sides[1]});
  if(error)throw error;
  plLoaded=false;await loadPlOnline(true);go('league');
 }catch(e){showAppAlert('Bearbeitung fehlgeschlagen: '+(e.message||e));}
}
function showArchived(i,push=true){const l=db.leagues.find(x=>x.id===i);if(!l)return;archiveLeagueId=i;view='league';if(push)window.history.pushState({ruefnerView:'league',archiveLeagueId:i},'','#league-archive');else window.history.replaceState({ruefnerView:'league',archiveLeagueId:i},'','#league-archive');ui.archive=i;document.getElementById('app').innerHTML=`<div class="shell">${header()}${btn('← Zurück',"window.history.back()",'secondary')}${leagueDetail(l)}</div>`}
function historyPage(){return `<h2>Spiele</h2>${db.games.map(g=>`<div class="panel">${esc(name(g.a))} gegen ${esc(name(g.b))} · ${esc(name(g.winner))} gewinnt</div>`).join('')}`}
// Die lokale PL-Statistik bleibt sichtbar; lokale Freundschaftsspiele nicht.
function leagueStatsOverview(){
 if(!plLoaded&&!plLoading&&!plError)setTimeout(()=>loadPlOnline(),0);const leagues=db.leagues.filter(l=>l.online);
 if(!leagues.length)return `<div class="section"><h2>🏆 Premier-League-Statistik</h2></div><div class="panel"><p class="muted">Noch keine Premier-League-Saison vorhanden.</p></div>`;
 return `<div class="section"><h2>🏆 Premier-League-Statistik</h2></div>`+leagues.map(l=>{
  const standings=leagueStandings(l).filter(x=>!player(x.pid)?.isDeleted);
  return `<div class="panel"><h3>${esc(l.title)} ${l.closed?'· Abgeschlossen':'· Aktiv'}</h3>${standingsTable(standings,l)}</div>`;
 }).join('');
}
function stats(){
 // Online-Freundschaftsspiele sind die einzige Quelle für die gemeinsame Rangliste.
 // Lokale Trainingsergebnisse bleiben privat; die Premier League wird separat online angebunden.
 return `${periodControls()}${cloudStatsTable()}${leagueStatsOverview()}<div class="section"><h2>🤖 Höchster besiegter Rüfner 3000</h2></div><div class="panel">${db.players.filter(p=>!p.isDeleted).map(p=>`<p>${esc(p.name)}: <strong>${COM_NAMES[db.record[p.id]]||'Noch keiner'}</strong></p>`).join('')}</div>`;
}
function rules(){const sections=[['Aufstellen','10 Becher in Pyramidenform (4–3–2–1), mittig und ca. 10 cm von der Tischkante.'],['Anspiel','Ein Team beginnt mit zwei Würfen. Bei Uneinigkeit: Schere, Stein, Papier.'],['Werfen','Pro Team zwei Bälle pro Runde. Der Ellenbogen bleibt hinter der Tischkante.'],['Abwehren','Nicht direkte Würfe dürfen abgewehrt werden; direkte Würfe nicht. Bälle im Becher dürfen nicht herausgeblasen werden.'],['Kombinationen','Zwei unterschiedliche Becher: beide weg und zwei neue Würfe. Derselbe Becher: Bombe, dieser und drei nächstgelegene Becher weg, danach zwei neue Würfe.'],['Trickshot','Kommt der Ball ohne Fremdeinwirkung über die Tischmitte zurück, gibt es einen Trickshot.'],['Death Cup','Triffst du einen bereits getroffenen, aber noch nicht ausgetrunkenen Becher, gewinnst du das Spiel sofort.'],['Eigentor','Triffst du versehentlich einen deiner eigenen Becher, muss dieser getrunken und vom Tisch entfernt werden.'],['Umfallende Becher','Noch nicht getroffener Becher: Muss nachgefüllt, getrunken und vom Tisch entfernt werden. Bereits getroffener Becher: Muss nachgefüllt und getrunken werden. Zusätzlich muss ein weiterer, noch nicht getroffener Becher vom Tisch entfernt werden.'],['On Fire','Trifft ein Spieler drei Würfe hintereinander, ist er «On Fire» und darf so lange weiterwerfen, bis er einen Wurf verfehlt.'],['Pants Down','Triffst du mit deinem ersten erfolgreichen Treffer den mittleren Becher, musst du deine Hose herunterlassen. Sie bleibt unten, bis du deinen nächsten Treffer erzielst.'],['Island','Steht ein gegnerischer Becher allein, darf vor dem Wurf Island angesagt werden. Treffer: Gegner wählt einen zusätzlichen Becher zum Entfernen. Fehlwurf oder falscher Becher: ein eigener Becher wird entfernt. Island kann mit Kombinationen und Bomben kombiniert werden.'],['Zusammenstellen','Einmal pro Spiel, zu Beginn eines regulären eigenen Wurfs – niemals während einer Kombination oder ihrer Zusatzwürfe. Bei 6 Bechern grosse Pyramide; 5 Full House (3 Varianten); 4 Vagina; 3 kleine Pyramide; 2 Paar (3 Varianten).'],['Trinken','Getroffene Becher werden ausgetrunken; die Originalregeln enthalten zusätzliche Zeit- und Strafbestimmungen.']];return `<div class="section"><h2>📖 Rüfner Beer Pong Reglement</h2><p class="muted">Kurzübersicht. Das vollständige Originaldokument liegt der App bei.</p></div>${sections.map(([h,p])=>`<details><summary>${h}</summary><p>${p}</p></details>`).join('')}<div class="panel"><a class="btn" style="display:inline-block;text-decoration:none" href="reglement.pdf" target="_blank" rel="noopener">📄 Vollständiges Reglement (PDF)</a></div>`}
window.history.replaceState({ruefnerView:'home'},'','#home');
// Match archive and read-only spectator mode. Existing result rows remain authoritative.
let archiveRows=[],archiveFilter='all',archiveExpanded=false,archiveLoading=false,archiveError='',archiveReturn=null,archiveLeagueId=null;
async function loadFriendArchive(){
 if(archiveLoading)return;archiveLoading=true;archiveError='';
 try{const {client}=await cloudUser();let rows=[];for(let offset=0;;offset+=500){const {data,error}=await client.from('ruefner_match_results').select('*').order('played_at',{ascending:false}).order('id',{ascending:false}).range(offset,offset+499);if(error)throw error;rows.push(...data);if(data.length<500)break;}
 const kingIds=new Set();
 try{for(let offset=0;;offset+=500){const {data,error}=await client.from('ruefner_kot_matches').select('client_match_id').order('client_match_id',{ascending:true}).range(offset,offset+499);if(error)throw error;for(const row of data||[])kingIds.add(row.client_match_id);if((data||[]).length<500)break;}}catch(e){console.warn('King-Zuordnung:',e.message);}
 archiveRows=rows.filter(r=>!kingIds.has(r.client_match_id)&&!r.kot_tournament_id&&!r.tournament_id&&!r.king_tournament_id&&!['king','kot'].includes(r.kind)&&!['king','kot'].includes(r.side_a?.archiveKind)&&!r.side_a?.forfait&&!r.side_b?.forfait);
 }catch(e){archiveError=e.message;}finally{archiveLoading=false;if(view==='friendArchive')render();}
}
function archiveSetFilter(v){archiveFilter=v;archiveExpanded=false;render();}
function archiveToggle(){archiveExpanded=!archiveExpanded;render();}
function archiveGame(r){return {id:r.client_match_id,date:r.played_at,a:plLocalId(r.player_a),b:plLocalId(r.player_b),winner:plLocalId(r.winner),kind:'friendly',sides:[r.side_a,r.side_b],displayDurationMs:r.side_a?.matchDurationMs??r.side_b?.matchDurationMs};}
function friendArchive(){const rows=archiveRows.filter(r=>archiveFilter==='all'||r.player_a===onlineUserId||r.player_b===onlineUserId);return `<div class="section"><h2>📜 Spielverlauf</h2></div>${btn('← Zurück',"window.history.back()",'secondary')}<div class="panel"><div class="row">${btn('Alle Spiele',"archiveSetFilter('all')",archiveFilter==='all'?'':'secondary')}${btn('Meine Spiele',"archiveSetFilter('mine')",archiveFilter==='mine'?'':'secondary')}</div></div>${archiveLoading?'<p>Spiele werden geladen …</p>':archiveError?`<p>${esc(archiveError)}</p>${btn('Erneut versuchen','loadFriendArchive()')}`:rows.length?rows.slice(0,archiveExpanded?rows.length:5).map(r=>{const g=archiveGame(r);return `<button class="panel archive-match" onclick="openFriendArchive(${archiveRows.indexOf(r)})"><small>${esc(new Date(g.date).toLocaleString('de-CH',{day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit'}))}</small><div class="archive-score"><span>${avatar(g.a)}${esc(name(g.a))}</span><strong>${g.sides[0]?.remaining??'–'} : ${g.sides[1]?.remaining??'–'}</strong><span>${avatar(g.b)}${esc(name(g.b))}</span><span>›</span></div></button>`}).join(''):'<p class="muted">Noch keine Spiele.</p>'}${rows.length>5?btn(archiveExpanded?'Weniger anzeigen':'Mehr anzeigen','archiveToggle()','secondary'):''}`;}
// King-Archiv: Gruppierung nach serverseitiger Turnier-ID, nicht nach Datum oder Spielern.
let kingArchiveRows=[],kingArchiveGroups=[],kingArchiveFilter='all',kingArchiveExpanded=false,kingArchiveOpen=new Set(),kingArchiveLoading=false,kingArchiveError='';
async function loadKingArchive(){
 if(kingArchiveLoading)return;
 kingArchiveLoading=true;kingArchiveError='';
 try{
  const {client}=await cloudUser();
  if(!onlineDirectoryLoaded&&!onlineDirectoryLoading)await loadOnlinePlayers();
  const rows=[];
  for(let offset=0;;offset+=500){
   const {data,error}=await client.from('ruefner_kot_matches').select('tournament_id,round_number,client_match_id,ruefner_match_results!inner(*)').order('tournament_id',{ascending:true}).order('round_number',{ascending:true}).range(offset,offset+499);
   if(error)throw error;rows.push(...(data||[]));if((data||[]).length<500)break;
  }
  await loadKotWinners(true);
  await loadKingOpen();
  // Without a verified winners list no tournament may be labelled unfinished.
  if(kotWinnersError||!kotWinnersLoaded)throw Error(kotWinnersError||'King-Sieger konnten noch nicht geladen werden.');
  kingArchiveRows=rows.map(r=>({...r.ruefner_match_results,tournament_id:r.tournament_id,round_number:r.round_number})).filter(r=>r.client_match_id&&r.side_a&&r.side_b);
  const groups=new Map();
  for(const r of kingArchiveRows){
   let group=groups.get(r.tournament_id);
   if(!group){group={id:r.tournament_id,rows:[],first:r.played_at,last:r.played_at,winner:kotWinnersOnline.find(w=>w.tournament_id===r.tournament_id)?.winner||null};groups.set(r.tournament_id,group);}
   group.rows.push(r);if(Date.parse(r.played_at)<Date.parse(group.first))group.first=r.played_at;if(Date.parse(r.played_at)>Date.parse(group.last))group.last=r.played_at;
  }
  kingArchiveGroups=[...groups.values()].sort((a,b)=>Date.parse(b.last)-Date.parse(a.last));
  for(const group of kingArchiveGroups)group.rows.sort((a,b)=>a.round_number-b.round_number);
 }catch(e){kingArchiveError=e.message||'Spielverlauf konnte nicht geladen werden.';}
 finally{kingArchiveLoading=false;if(view==='kingArchive')render();}
}
function kingArchiveSetFilter(v){kingArchiveFilter=v;kingArchiveExpanded=false;kingArchiveOpen.clear();render();}
function kingArchiveToggle(){kingArchiveExpanded=!kingArchiveExpanded;render();}
function kingArchiveToggleGroup(i){const t=kingArchiveGroups[i];if(!t)return;if(kingArchiveOpen.has(t.id))kingArchiveOpen.delete(t.id);else kingArchiveOpen.add(t.id);render();}
function kingArchivePlayerName(uid){return db.players.find(p=>p.onlineId===uid)?.name||'Unbekannt';}
function kingArchiveGame(r){return {...archiveGame(r),kind:'king',a:db.players.find(p=>p.onlineId===r.player_a)?.id||r.player_a,b:db.players.find(p=>p.onlineId===r.player_b)?.id||r.player_b,winner:db.players.find(p=>p.onlineId===r.winner)?.id||r.winner};}
function kingArchiveResultLine(r){
 const g=kingArchiveGame(r),w=g.winner===g.a?0:1;
 const winner=w===0?r.player_a:r.player_b,loser=w===0?r.player_b:r.player_a;
 // Dasselbe Ergebnisformat wie Premier League: Sieger, verbleibende Becher, Verlierer.
 return `<button class="btn secondary" style="width:100%;margin-top:6px;overflow-wrap:anywhere;white-space:normal" onclick="openKingArchive(${kingArchiveRows.indexOf(r)})">🔒 ${esc(kingArchivePlayerName(winner))} ${esc(g.sides[w]?.remaining??'–')}:${esc(g.sides[1-w]?.remaining??'–')} ${esc(kingArchivePlayerName(loser))} · 📊</button>`;
}
function kingArchive(){
 const groups=kingArchiveGroups.filter(t=>kingArchiveFilter==='all'||t.rows.some(r=>r.player_a===onlineUserId||r.player_b===onlineUserId));
 const status=kingArchiveLoading?'<p class="muted">Turniere werden geladen …</p>':kingArchiveError?`<p class="notice">${esc(kingArchiveError)}</p>${btn('Erneut versuchen','loadKingArchive()','secondary')}`:groups.length?groups.slice(0,kingArchiveExpanded?groups.length:5).map(t=>{
  const open=kingArchiveOpen.has(t.id);
  const heading=t.winner?'👑 King: '+kingArchivePlayerName(t.winner):(kot?.tournamentId===t.id||kingActiveRows().some(r=>r.tournament_id===t.id))?'⏳ Turnier fortsetzbar':'Nicht abgeschlossen · kein King';
  const date=new Date(t.first).toLocaleString('de-CH',{day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit'});
  return `<div class="panel"><button class="btn secondary" style="width:100%;text-align:left" aria-expanded="${open}" onclick="kingArchiveToggleGroup(${kingArchiveGroups.indexOf(t)})"><span style="float:right">${open?'▲':'▼'}</span><strong>${esc(heading)}</strong><br><small>${esc(date)} · ${t.rows.length} ${t.rows.length===1?'Spiel':'Spiele'}</small></button>${open?t.rows.map(kingArchiveResultLine).join(''):''}</div>`;
 }).join(''):'<p class="muted">Noch keine Turniere.</p>';
 return `<div class="section"><h2>📜 Spielverlauf</h2><p class="muted">King of the Table</p></div>${btn('← Zurück',"window.history.back()",'secondary')}<div class="panel"><div class="row">${btn('Alle Spiele',"kingArchiveSetFilter('all')",kingArchiveFilter==='all'?'':'secondary')}${btn('Meine Spiele',"kingArchiveSetFilter('mine')",kingArchiveFilter==='mine'?'':'secondary')}</div></div>${status}${!kingArchiveLoading&&!kingArchiveError&&groups.length>5?btn(kingArchiveExpanded?'Weniger anzeigen':'Mehr anzeigen','kingArchiveToggle()','secondary'):''}`;
}
function openKingArchive(i){
 const r=kingArchiveRows[i];if(!r?.side_a||!r?.side_b)return;
 archiveReturn='kingArchive';completedMatchSummary=kingArchiveGame(r);go('matchSummary');
}
function archiveDuration(g){for(const v of [g.displayDurationMs,g.sides?.[0]?.matchDurationMs,g.sides?.[1]?.matchDurationMs]){if(v!=null&&v!==''&&Number.isFinite(Number(v))&&Number(v)>=0)return Number(v);}return null;}
async function recoverArchiveDuration(g){if(archiveDuration(g)!=null)return;try{const client=await getCloudClient();let q=client.from('ruefner_live_matches').select('state,summary').eq('status','finished');if(g.kind==='friendly')q=q.eq('id',g.id);else if(g.kind==='league'&&g.ref){q=q.eq('state->>kind','league').eq('state->ref->>league',String(g.ref.league)).eq('state->ref->>night',String(g.ref.night)).eq('state->ref->>stage',String(g.ref.stage));if(g.ref.gameNo>1||g.ref.starter)q=q.eq('state->ref->>gameNo',String(g.ref.gameNo||1));}else return;const {data,error}=await q;if(error)throw error;const rows=(data||[]).filter(r=>r.summary&&r.state&&r.summary.winner===plOnlineId(g.winner)&&[r.state.a,r.state.b].includes(plOnlineId(g.a))&&[r.state.a,r.state.b].includes(plOnlineId(g.b)));if(rows.length!==1)return;const r=rows[0];let duration=archiveDuration(r.summary);if(duration==null&&Number.isFinite(r.state.startedAt)&&Number.isFinite(r.state.endedAt)&&r.state.endedAt>=r.state.startedAt)duration=r.state.endedAt-r.state.startedAt;if(duration!=null){g.displayDurationMs=duration;if(view==='matchSummary'&&completedMatchSummary===g)render();}}catch(e){console.warn('Archiv-Spielzeit:',e.message);}}
function openFriendArchive(i){const r=archiveRows[i];if(!r?.side_a||!r?.side_b)return;archiveReturn='friendArchive';completedMatchSummary=archiveGame(r);go('matchSummary');recoverArchiveDuration(completedMatchSummary);}
function openPlArchive(id){const g=db.games.find(x=>x.id===id&&x.kind==='league'&&!x.forfait);if(!g)return;archiveReturn=archiveLeagueId?'archivedLeague':'league';completedMatchSummary=g;go('matchSummary');recoverArchiveDuration(g);}
let liveRows=[],watchId=null,watchRow=null,liveChannel=null,liveFetching=false,liveLast='',livePending=null,liveFinalQueue=[],liveWriting=false,liveHeartbeat=0,liveError='',liveOwner=null;
function liveEligible(){return match&&['friendly','league'].includes(match.kind)&&onlineUserId;}
function liveSnapshot(){const {undo,log,...state}=match;return {...state,a:plOnlineId(match.a),b:plOnlineId(match.b),winner:match.winner?plOnlineId(match.winner):null,displayUi:{islandActive:!!ui.islandActive,ownGoal:!!ui.ownGoal,trickFlash:ui.trickFlash||null,pantsFlash:ui.pantsFlash||null}};}
function queueLivePublish(force=false){if(view!=='game'||!liveEligible())return;const state=liveSnapshot();if(!state.a||!state.b)return;const key=JSON.stringify(state);if(!force&&key===liveLast)return;liveLast=key;liveOwner=match.id;livePending={id:match.id,owner_id:onlineUserId,state,status:'active',summary:null};flushLive();}
async function flushLive(){if(liveWriting||(!livePending&&!liveFinalQueue.length))return;liveWriting=true;const row=liveFinalQueue.length?liveFinalQueue.shift():livePending;if(row===livePending)livePending=null;try{const client=await getCloudClient();const {error}=await client.from('ruefner_live_matches').upsert(row);if(error)throw error;liveError='';}catch(e){liveError=e.message;liveLast='';console.warn('Live:',e.message);}finally{liveWriting=false;if(livePending||liveFinalQueue.length)flushLive();}}
function endLive(g=null){if(!liveEligible())return;const state=liveSnapshot();if(!state.a||!state.b)return;if(livePending?.id===match.id)livePending=null;liveFinalQueue.push({id:match.id,owner_id:onlineUserId,state,status:g?'finished':'cancelled',summary:g?{...g,a:state.a,b:state.b,winner:plOnlineId(g.winner)}:null});liveLast='';liveOwner=null;flushLive();}
async function refreshLive(){if(!onlineUserId||liveFetching)return;liveFetching=true;try{const client=await getCloudClient();if(!liveChannel){liveChannel=client.channel('ruefner-spectator').on('postgres_changes',{event:'*',schema:'public',table:'ruefner_live_matches'},()=>refreshLive()).subscribe();}const {data,error}=await client.from('ruefner_live_matches').select('*').gte('updated_at',new Date(Date.now()-90000).toISOString()).order('updated_at',{ascending:false});if(error)throw error;liveRows=(data||[]).filter(r=>r.status==='active');if(watchId&&view==='spectator'){const r=(data||[]).find(x=>x.id===watchId);if(r?.status==='finished'&&r.summary){const g=r.summary;completedMatchSummary={...g,a:plLocalId(g.a),b:plLocalId(g.b),winner:plLocalId(g.winner)};archiveReturn='home';watchId=null;liveStatsOpen=false;view='matchSummary';window.history.replaceState({ruefnerView:'matchSummary'},'','#matchSummary');render();}else if(r?.status==='cancelled'){watchId=null;liveStatsOpen=false;window.history.back();}else{watchRow=r||null;render();}}else if(view==='home')render();}catch(e){console.warn('Live lesen:',e.message);if(view==='spectator'){watchRow=null;render();}}finally{liveFetching=false;}}
function liveHomeMarkup(){return liveRows.length?`<div class="panel"><h3>🔴 Laufende Spiele</h3>${liveRows.map((r,i)=>{const g=r.state;return `<button class="archive-match" onclick="watchLive(${i})"><small>${g.kind==='league'?'Premier League':'Freundschaftsspiel'}</small><div class="archive-score"><span>${avatar(plLocalId(g.a))}${esc(name(plLocalId(g.a)))}</span><strong>${g.sides[0].cups.length} : ${g.sides[1].cups.length}</strong><span>${avatar(plLocalId(g.b))}${esc(name(plLocalId(g.b)))}</span></div><small>👁 Live zuschauen</small></button>`}).join('')}</div>`:'';}
function watchLive(i){if(match)return;watchRow=liveRows[i];if(!watchRow)return;watchId=watchRow.id;liveStatsOpen=false;go('spectator');refreshLive();}
function spectatorStats(){liveStatsOpen=!liveStatsOpen;render();}
function spectatorPage(){if(!watchRow)return `<div class="panel"><p>Live-Verbindung unterbrochen. Warte auf das Spiel …</p>${btn('Zurück',"window.history.back()")}</div>`;const original=match,oldUi=ui;try{const state=watchRow.state;match={...state,a:plLocalId(state.a),b:plLocalId(state.b),winner:state.winner?plLocalId(state.winner):null};ui=state.displayUi||{};const a=match.a,b=match.b;const board=i=>cupBoard(i).replace(/ onclick="[^"]*"/g,'').replace(/<button /g,'<button tabindex="-1" aria-disabled="true" ').replace('class="cupfield','inert class="cupfield');const label=(i,p)=>`<div class="table-side-label ${i?'player-top':'player-bottom'} ${match.turn===i?'is-active':''}">${avatar(p)}<div class="player-label"><strong>${esc(name(p))}</strong>${match.turn===i?` · Wurf ${Math.min(match.round.length+1,2)} von 2`:''}</div></div>`;const status=match.finished?'🏆 '+name(match.winner)+' gewinnt · Ergebnis wird bestätigt':match.pending?'💣 Bombe':match.islandChoice||ui.islandActive?'🏝️ Island':ui.ownGoal?'⚽ Eigentor':match.bonusPhase?'🎩 Trickshot '+(trickNames[match.bonusType]||''):'';return `<div class="game-screen"><div class="fullscreen-status">🔴 LIVE · Zuschauer ${esc(status)}</div><div class="table-with-actions"><div class="matchstack">${label(1,b)}${board(1)}<div class="table-middle-line"></div>${board(0)}${label(0,a)}<button class="live-stats-tab" onclick="spectatorStats()">STATISTIK</button><button class="game-exit" onclick="window.history.back()">✕</button></div></div>${liveStatsMarkup().replaceAll('closeLiveStats()','spectatorStats()')}</div>`;}finally{match=original;ui=oldUi;}}
setInterval(()=>{if(liveEligible()&&view==='game')queueLivePublish(true);},20000);
setInterval(()=>{if(view==='home'||view==='spectator')refreshLive();},3000);
setInterval(()=>{if(view==='king'&&!kot&&!kingBusy&&onlineUserId)loadKingOpen();else kingCheckControl();},15000);

render();
if('serviceWorker' in navigator&&location.protocol.startsWith('http'))navigator.serviceWorker.register('./sw.js?v=63').catch(()=>{});

// V2.8: Authentifizierte Rolle steuert die Online-Navigation, nicht das lokale Host-Profil.
(async function syncOnlineNavigation(){
 try{
  const cfg=window.RUEFNER_SUPABASE;if(!cfg?.url||!cfg?.publishableKey)return;
  const client=await getCloudClient();const {data:{user}}=await client.auth.getUser();if(!user)return;
  const {data:profile,error}=await client.from('player_profiles').select('username,is_admin,is_blocked,is_deleted').eq('id',user.id).single();
  if(error||!profile||profile.is_blocked||profile.is_deleted)return;
  onlineNavRole=profile.is_admin?'admin':'player';onlineNavName=profile.username;onlineUserId=user.id;
  playerPreview=profile.is_admin&&new URLSearchParams(location.search).get('spieleransicht')==='1';
  if(playerPreview){view='home';window.history.replaceState({ruefnerView:'home'},'','#home');}
  await loadOnlinePlayers();
  const mine=db.players.find(p=>p.onlineId===user.id&&!p.isDeleted);if(mine){db.current=mine.id;save();}
  render();
 }catch(e){/* Ohne Verbindung bleibt die Anmeldung erreichbar. */}
})();