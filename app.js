(() => {
  const $ = (q, root=document) => root.querySelector(q);
  const $$ = (q, root=document) => [...root.querySelectorAll(q)];
  const API = "/api/football";
  let dataPauseUntil=0, scoresRequest=0, searchRequest=0, authClient=null, authMode="signin", currentUser=null;
  const state = { date: localDate(), liveOnly: false, league: null, clubMatches: null, clubName: "", matches: [], live: [], view: "scores", toastTimer: null, stadiumCache: new Map() };
  function localDate(d=new Date()) { const parts=new Intl.DateTimeFormat("en-CA",{timeZone:"America/Argentina/Buenos_Aires",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(d); const value=type=>parts.find(x=>x.type===type).value; return `${value("year")}-${value("month")}-${value("day")}`; }
  function esc(v="") { return String(v).replace(/[&<>"']/g, c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c])); }
  function safeUrl(v) { try { const u=new URL(v); return ["https:","http:"].includes(u.protocol) ? u.href : "#"; } catch { return "#"; } }
  function toast(message) { const t=$("#toast"); t.textContent=message; t.classList.add("show"); clearTimeout(state.toastTimer); state.toastTimer=setTimeout(()=>t.classList.remove("show"),3600); }
  function authReady(){const c=window.GIALLO_CONFIG||{};return Boolean(c.supabaseUrl&&c.supabaseAnonKey&&window.supabase?.createClient);}
  function openAuth(){const modal=$("#authModal"),form=$("#authForm"),switcher=$("#authSwitch"),logout=$("#authLogout"),message=$("#authMessage");modal.classList.remove("hidden");if(!authReady()){form.classList.add("hidden");switcher.classList.add("hidden");logout.classList.add("hidden");message.textContent="El acceso con cuenta se está terminando de configurar. Podés seguir usando Resultados y Minijuegos sin registrarte.";return;}const c=window.GIALLO_CONFIG;if(!authClient)authClient=window.supabase.createClient(c.supabaseUrl,c.supabaseAnonKey);form.classList.toggle("hidden",Boolean(currentUser));switcher.classList.toggle("hidden",Boolean(currentUser));logout.classList.toggle("hidden",!currentUser);$("#authTitle").textContent=currentUser?"Tu cuenta de Giallo":authMode==="signup"?"Crear cuenta":"Iniciar sesión";message.textContent=currentUser?`Sesión iniciada como ${currentUser.email}.`:authMode==="signup"?"Registrate con tu email y una contraseña de al menos 8 caracteres.":"Iniciá sesión para acceder a tu cuenta.";$("#authSubmit").textContent=authMode==="signup"?"Crear cuenta":"Iniciar sesión";$("#authPassword").autocomplete=authMode==="signup"?"new-password":"current-password";}
  const FAVORITES_KEY="gialloFavoriteTeamsV1";
  function favoritesStorageKey(userId=currentUser?.id){return userId?`${FAVORITES_KEY}:user:${userId}`:FAVORITES_KEY;}
  function readFavorites(key=favoritesStorageKey()){try{const list=JSON.parse(localStorage.getItem(key)||"[]");return Array.isArray(list)?list.filter(x=>x && Number.isSafeInteger(Number(x.id)) && Number(x.id)>0 && typeof x.name==="string" && x.name.length<=100).slice(0,50):[];}catch{return [];}}
  let lastAuthUserId=null;
  async function loadCloudFavorites(userId,legacyFavorites=[]){if(!authClient||!userId)return;try{const {data,error}=await authClient.from("favorites").select("team_id,team_name").order("created_at",{ascending:true});if(error)throw error;const cloud=(data||[]).filter(x=>Number.isSafeInteger(Number(x.team_id))&&Number(x.team_id)>0&&typeof x.team_name==="string").map(x=>({id:Number(x.team_id),name:x.team_name}));const local=readFavorites(favoritesStorageKey(userId)),merged=[...cloud];for(const item of [...local,...legacyFavorites])if(!merged.some(x=>x.id===item.id))merged.push(item);favorites=merged.slice(0,50);localStorage.setItem(favoritesStorageKey(userId),JSON.stringify(favorites));renderFavorites();const additions=favorites.filter(item=>!cloud.some(x=>x.id===item.id));if(additions.length){const {error:insertError}=await authClient.from("favorites").insert(additions.map(item=>({user_id:userId,team_id:item.id,team_name:item.name})));if(insertError)throw insertError;}localStorage.removeItem(FAVORITES_KEY);updateFavoriteLabels();}catch(error){console.warn("No se pudieron sincronizar los favoritos",error);toast("No se pudieron sincronizar los favoritos; quedan guardados en este dispositivo.");}}
  async function syncAuthSession(session){const oldId=currentUser?.id||null,newUser=session?.user||null,newId=newUser?.id||null;const oldGuest=oldId?[]:readFavorites(FAVORITES_KEY);currentUser=newUser;const button=$("#authButton");if(button)button.textContent=currentUser?"Mi cuenta":"Iniciar sesión";if(newId===lastAuthUserId)return;lastAuthUserId=newId;if(currentUser)await loadCloudFavorites(currentUser.id,oldGuest);else{favorites=readFavorites(FAVORITES_KEY);renderFavorites();updateFavoriteLabels();}}
  function updateFavoriteLabels(){const note=$("#favoritesNote");if(note)note.textContent=currentUser?"Sincronizados con tu cuenta.":"Guardados solo en este dispositivo, sin cuenta.";}
  let favorites=readFavorites();
  function isFavorite(id){return favorites.some(x=>String(x.id)===String(id));}
  async function saveFavorite(id,name){
    id=Number(id);name=String(name||"").trim().slice(0,100);
    if(!Number.isSafeInteger(id)||id<=0||!name)return;
    const removing=isFavorite(id), next=removing?favorites.filter(x=>Number(x.id)!==id):[...favorites,{id,name}];
    if(next.length>50){toast("Podés guardar hasta 50 equipos favoritos.");return;}
    try{localStorage.setItem(favoritesStorageKey(),JSON.stringify(next));favorites=next;renderFavorites();updateFavoriteLabels();updateFavoriteButtons();if(currentUser&&authClient){const query=removing?authClient.from("favorites").delete().eq("user_id",currentUser.id).eq("team_id",id):authClient.from("favorites").insert({user_id:currentUser.id,team_id:id,team_name:name});const {error}=await query;if(error){toast("Quedó guardado en este dispositivo, pero no se pudo sincronizar.");return;}toast(removing?`${name} se quitó de tus favoritos.`:`${name} se sincronizó con tu cuenta.`);}else toast(removing?`${name} se quitó de favoritos.`:`${name} se guardó en este dispositivo.`);}catch{toast("No se pudo guardar. Revisá si el navegador permite almacenamiento local.");}
  }
  function updateFavoriteButtons(){document.querySelectorAll(".favorite-toggle").forEach(b=>{const active=isFavorite(b.dataset.teamId);b.textContent=active?"★":"☆";b.setAttribute("aria-pressed",String(active));b.setAttribute("aria-label",`${active?"Quitar":"Guardar"} ${b.dataset.teamName} ${active?"de":"en"} favoritos`);});}
  function renderFavorites(){const el=$("#favoritesList");if(!el)return;if(!favorites.length){el.innerHTML="";return;}el.innerHTML=favorites.map(t=>`<div class="favorite-chip"><button class="favorite-open" data-id="${esc(t.id)}" data-name="${esc(t.name)}" aria-label="Ver partidos de ${esc(t.name)}">${esc(t.name)}</button><button class="favorite-remove" data-id="${esc(t.id)}" data-name="${esc(t.name)}" aria-label="Quitar ${esc(t.name)} de favoritos">×</button></div>`).join("");$$('.favorite-open',el).forEach(b=>b.addEventListener('click',()=>selectTeam(b.dataset.id,b.dataset.name)));$$('.favorite-remove',el).forEach(b=>b.addEventListener('click',()=>saveFavorite(b.dataset.id,b.dataset.name)));}
  async function selectTeam(id,name){searchRequest++;if(!Number.isSafeInteger(Number(id))||Number(id)<=0)return;const token=++scoresRequest;state.league=null;state.clubMatches=null;state.clubName=name;state.liveOnly=false;$("#leagueQuery").value=name;$("#clearFilter").classList.remove("hidden");$("#leagueResults").innerHTML="";setView("scores");$("#matchesArea").innerHTML=`<div class="loading-card glass"><span class="spinner"></span><span>Cargando partidos de ${esc(name)}…</span></div>`;try{const data=await call("get_team",{team_id:Number(id)});if(token!==scoresRequest)return;const matches=arr(data?.matches||data?.team?.matches||data);state.clubMatches=matches;state.matches=matches;$("#liveOnly").classList.remove("active");$("#liveBanner").classList.add("hidden");renderGroups(matches,$("#matchesArea"));bindGroupButtons($("#matchesArea"));window.GIALLO_MATCHES=matches;}catch(e){if(token!==scoresRequest)return;$("#matchesArea").innerHTML=`<div class="error-state glass"><b>No pude cargar los partidos de ${esc(name)}</b><span>${esc(e.message)}</span></div>`;}}
  async function call(tool,args={}) {
    if(Date.now()<dataPauseUntil)throw new Error("El servicio de datos alcanzó su límite diario. Probá nuevamente más tarde.");
    const response=await fetch(API,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({tool,args})});
    const payload=await response.json().catch(()=>({error:"Respuesta inválida del servidor."}));
    if(!response.ok || !payload.ok) throw new Error(payload.error||`Error ${response.status}`);
    return unpack(payload.data);
  }
  function unpack(result) {
    if(result?.isError){const raw=(result.content||[]).map(x=>x.text||"").join(" ");if(/quota|daily.*limit|rate.?limit|request limit/i.test(raw)){const reset=raw.match(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z/);const midnightUtc=new Date();midnightUtc.setUTCHours(24,0,0,0);dataPauseUntil=reset?Date.parse(reset[0]):/midnight UTC/i.test(raw)?midnightUtc.getTime():Date.now()+5*60_000;if(!Number.isFinite(dataPauseUntil)||dataPauseUntil<Date.now())dataPauseUntil=Date.now()+5*60_000;const time=new Intl.DateTimeFormat("es-AR",{timeZone:"America/Argentina/Buenos_Aires",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).format(dataPauseUntil);throw new Error(`Se agotó el límite diario de datos. Volvé a intentar desde las ${time} (hora argentina).`);}throw new Error("No se pudieron obtener los datos en este momento.");}
    const text=(result?.content||[]).filter(x=>x.type==="text").map(x=>x.text).join("\n");
    if(text) { try { return JSON.parse(text); } catch { return {message:text}; } }
    return result;
  }
  function arr(data) {
    if(Array.isArray(data)) return data;
    if(!data||typeof data!=="object") return [];
    for(const k of ["matches","fixtures","data","results","leagues","teams","standings","table","players"]) if(Array.isArray(data[k])) return data[k];
    if(data.result && typeof data.result==="object") return arr(data.result);
    return [];
  }
  function get(obj,...keys) { for(const k of keys) if(obj?.[k]!==undefined&&obj[k]!==null) return obj[k]; return ""; }
  function label(v) { if(v&&typeof v==="object") return String(get(v,"name","team_name","short_name","title")||""); return String(v??""); }
  function teams(m) { const hv=get(m,"home_team","home_name","home","team_home","local"), av=get(m,"away_team","away_name","away","team_away","visitor"); const home=typeof hv==="object"?get(hv,"name","team_name","short_name","title"):hv, away=typeof av==="object"?get(av,"name","team_name","short_name","title"):av; return {home,away,homeId:get(m,"home_id","home_team_id")||get(hv,"id","team_id"),awayId:get(m,"away_id","away_team_id")||get(av,"id","team_id"),homeLogo:get(m,"home_logo","home_badge","home_image")||get(hv,"logo_url","logo","badge","crest","image"),awayLogo:get(m,"away_logo","away_badge","away_image")||get(av,"logo_url","logo","badge","crest","image")}; }
  function status(m) { return String(get(m,"status","state","match_status")||"Scheduled"); }
  function isLive(m) { return /live|1h|2h|ht|in.?play|playing/i.test(status(m)); }
  function scores(m) { let home=get(m,"home_score","score_home","home_goals"), away=get(m,"away_score","score_away","away_goals"); const raw=get(m,"score","scores"); if((home===""||away==="")&&typeof raw==="string"){const match=raw.match(/(\d+)\s*[-–:]\s*(\d+)/); if(match){home=match[1];away=match[2];}} else if((home===""||away==="")&&raw&&typeof raw==="object"){home=home!==""?home:get(raw,"home","home_score");away=away!==""?away:get(raw,"away","away_score");} return [home,away]; }
  function scoreText(m) { const [h,a]=scores(m); return h!==""&&a!==""?`${esc(h)} <i>:</i> ${esc(a)}`:"— <i>:</i> —"; }
  function competition(m) { const c=get(m,"league_name","competition","league","tournament"); return (typeof c==="object"?get(c,"name","league_name","title"):c)||"Fútbol"; }
  function minute(m) { const v=get(m,"minute","elapsed","time"); if(v==="") return ""; const text=String(v); return /\d/.test(text)?text.replace(/'$/,'')+"′":text; }
  function kickTime(m) { const raw=get(m,"kickoff_utc","datetime","date_time","date");if(!raw)return "";if(/^\d{4}-\d{2}-\d{2}$/.test(String(raw))){const d=new Date(`${raw}T12:00:00`);return Number.isNaN(d.getTime())?"":new Intl.DateTimeFormat("es-AR",{day:"numeric",month:"short",timeZone:"America/Argentina/Buenos_Aires"}).format(d);}const d=new Date(raw);return Number.isNaN(d.getTime())?"":new Intl.DateTimeFormat("es-AR",{timeZone:"America/Argentina/Buenos_Aires",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).format(d); }
  function badge(m) { const s=status(m); if(isLive(m)) return `<span class="match-status live"><i></i>${esc(minute(m)||s.toUpperCase())}</span>`; if(/FT|AET|PENS|finished|ended/i.test(s)) return `<span class="match-status">${esc(s.toUpperCase())}</span>`; if(/scheduled|not.?started|upcoming/i.test(s))return `<span class="match-status upcoming">${esc(kickTime(m)||s)}</span>`;return `<span class="match-status upcoming">${esc(s)}</span>`; }
  function teamLogo(src,name,id) { const initials=String(name||"?").split(/\s+/).slice(0,2).map(x=>x[0]).join("").toUpperCase(); let image=safeUrl(src); if(image==="#"&&typeof src==="string"&&/^espn-\d+\.png$/.test(src)) image=`https://a.espncdn.com/i/teamlogos/soccer/500/${src.match(/\d+/)[0]}.png`; if(image==="#"&&Number.isInteger(Number(id))&&Number(id)>0) image=`/api/team-logo?team_id=${Number(id)}`; const palette=["#7c2638","#1559a8","#e4c42b","#32865a","#a64232","#ece9de","#d57a26","#683a88"]; let hash=0;for(const ch of String(name||""))hash=(hash*31+ch.charCodeAt(0))>>>0;const color=palette[hash%palette.length]; return image!=="#"?`<img class="team-logo" src="${esc(image)}" data-initials="${esc(initials)}" data-color="${color}" alt="Escudo de ${esc(name)}" loading="lazy">`:`<span class="team-fallback" style="--club-color:${color}" aria-label="${esc(name)}">${esc(initials)}</span>`; }
  function watchBrokenLogos(root) { $$("img.team-logo",root).forEach(img=>img.addEventListener("error",()=>{const fallback=document.createElement("span");fallback.className="team-fallback";fallback.textContent=img.dataset.initials||"?";fallback.style.setProperty("--club-color",img.dataset.color||"#344b68");img.replaceWith(fallback);},{once:true})); }
  function leaguePriority(items) {
    const sample=items[0]||{}, name=String(competition(sample)).toLowerCase(), geo=String(get(sample,"league_geo","country","league_country")||get(sample?.league,"geo","country","zone")||"").toLowerCase();
    let rank=0;
    if(geo==="ar"||geo.startsWith("ar-")||geo.includes("argentina")||/argentina|liga profesional|primera nacional|copa argentina/.test(name)) rank=-120;
    else if(/uefa champions league|^champions league$|world cup|copa mundial|copa am[eé]rica/.test(name)) rank=-100;
    else if(/libertadores/.test(name)) rank=-95;
    else if(/^premier league$|english premier league/.test(name)||geo.startsWith("gb-" )&&/premier league/.test(name)) rank=-90;
    else if(/^la liga$|spanish la liga|spain.*la liga/.test(name)) rank=-85;
    else if(/^serie a$|italian serie a/.test(name)||(/serie a/.test(name)&&/ital|ita/.test(geo))) rank=-80;
    else if(/bundesliga/.test(name)) rank=-75;
    else if(/ligue 1/.test(name)) rank=-70;
    else if(/sudamericana/.test(name)) rank=-65;
    else if(/copa del rey|fa cup|coppa italia|dfb-pokal/.test(name)) rank=-60;
    return rank+(items.some(isLive)?-0.5:0);
  }
  function groupMatches(matches) {
    const groups=new Map(); for(const m of matches) { const key=competition(m)||"Fútbol"; if(!groups.has(key)) groups.set(key,[]); groups.get(key).push(m); }
    return [...groups.entries()].map(([name,items])=>[name,items.sort((a,b)=>{const ta=Date.parse(get(a,"kickoff_utc","datetime","date")||"")||0,tb=Date.parse(get(b,"kickoff_utc","datetime","date")||"")||0;return ta-tb;})]).sort((a,b)=>leaguePriority(a[1])-leaguePriority(b[1])||a[0].localeCompare(b[0]));
  }
  function renderMatch(m) {
    const t=teams(m), id=get(m,"match_id","id","fixture_id"), hs=String(t.home||get(m,"home_short","home_team_short")), as=String(t.away||get(m,"away_short","away_team_short"));
    return `<article class="match-card" data-match-id="${esc(id)}" tabindex="0" aria-label="Abrir partido: ${esc(hs)} vs ${esc(as)}"><div class="match-state">${badge(m)}${state.clubMatches&&get(m,"date")?`<small class="club-match-date">${esc(get(m,"date"))}</small>`:""}</div><div class="team home-team">${teamLogo(t.homeLogo,t.home,t.homeId)}<span>${esc(hs)}</span></div><div class="match-score">${scoreText(m)}</div><div class="team away-team">${teamLogo(t.awayLogo,t.away,t.awayId)}<span>${esc(as)}</span></div><button class="details-btn" data-detail="${esc(id)}" aria-label="Ver detalle de ${esc(hs)} y ${esc(as)}">›</button></article>`;
  }
  function renderGroups(matches,container) {
    const groups=groupMatches(matches); if(!matches.length) { container.innerHTML=`<div class="empty-state glass"><div class="empty-ball">⚽</div><b>No hay partidos para mostrar</b><span>Probá con otra fecha o quitá el filtro de competición.</span></div>`; return; }
    container.innerHTML=groups.map(([name,items])=>`<section class="competition-group glass"><div class="competition-heading"><button class="competition-title" data-league="${esc(name)}" data-league-id="${esc(get(items[0],"league_id")||get(items[0]?.league,"id"))}">${esc(name)}</button><span class="competition-count">${items.length} ${items.length===1?"partido":"partidos"}</span></div><div class="match-grid">${items.map(renderMatch).join("")}</div></section>`).join("");
    watchBrokenLogos(container);
    $$(".match-card",container).forEach(card=>{card.addEventListener("click",e=>{if(e.target.closest("button,a"))return;showDetails(card.dataset.matchId);});card.addEventListener("keydown",e=>{if(e.target===card&&(e.key==="Enter"||e.key===" ")){e.preventDefault();showDetails(card.dataset.matchId);}});});
  }
  async function loadScores(quiet=false) {
    const token=++scoresRequest; const area=$("#matchesArea"); if(!quiet||!state.matches.length) area.innerHTML=`<div class="loading-card glass"><span class="spinner"></span><span>Actualizando partidos…</span></div>`;
    $("#matchDate").value=state.date;
    if(state.clubMatches){state.matches=state.clubMatches;const shown=state.liveOnly?state.matches.filter(isLive):state.matches;$("#liveCount").textContent=state.matches.filter(isLive).length;$("#liveBanner").classList.toggle("hidden",!state.matches.some(isLive));renderGroups(shown,area);bindGroupButtons(area);window.GIALLO_MATCHES=state.matches;return;}
    const args={date:state.date}; if(state.league?.id) args.league_id=Number(state.league.id);
    try {
      const [dayResult,liveResult]=await Promise.allSettled([call("get_matches",args),call("get_live_matches",state.league?.id?{league_id:Number(state.league.id)}:{})]);
      if(token!==scoresRequest)return;
      if(dayResult.status==="rejected" && liveResult.status==="rejected") throw dayResult.reason;
      let day=dayResult.status==="fulfilled"?arr(dayResult.value):[];
      let live=liveResult.status==="fulfilled"?arr(liveResult.value):[];
      state.live=live;
      const merged=[], seen=new Set();
      [...(state.date===localDate()?live:[]),...day].forEach(m=>{const id=get(m,"match_id","id","fixture_id"); if(id!==""){if(seen.has(String(id))) return; seen.add(String(id));} merged.push(m);});
      state.matches=merged;
      const actualLive=state.matches.filter(isLive); $("#liveCount").textContent=actualLive.length;
      $("#liveBanner").classList.toggle("hidden",!actualLive.length);
      $("#liveOnly").classList.toggle("active",state.liveOnly);
      const matches=state.liveOnly?actualLive:state.matches;
      renderGroups(matches,area);
      bindGroupButtons(area);
      window.GIALLO_MATCHES=state.matches;
      if(dayResult.status==="rejected") toast("No se pudo cargar el calendario de esta fecha.");
      if(liveResult.status==="rejected") console.warn("No se pudo consultar partidos en vivo.");
    } catch(e) {
      if(token!==scoresRequest)return;
      if(quiet&&state.matches.length){toast("No se pudo actualizar ahora; mantengo los marcadores que ya estaban cargados.");return;}
      area.innerHTML=`<div class="error-state glass"><div>⚠</div><b>No se pudieron cargar los partidos</b><span>${esc(e.message)}</span><button class="primary-btn" id="retryLoad">Reintentar</button></div>`;
      $("#retryLoad")?.addEventListener("click",loadScores);
    }
  }
  async function showDetails(id) {
    if(!id) return toast("Este partido no tiene un identificador disponible.");
    const modal=$("#matchModal"), content=$("#matchDetails"); modal.classList.remove("hidden"); content.innerHTML=`<div class="loading-card"><span class="spinner"></span><span>Cargando detalles…</span></div>`;
    try {
      const data=await call("get_match",{match_id:Number(id)});
      const m=data?.match||data?.fixture||data, t=teams(m), events=arr(data?.events||m?.events);
      const [hs,as]=scores(m);
      const stadium=get(m,"home_stadium","venue","stadium"), city=get(m,"home_city","city");const goalEvents=events.filter(ev=>/goal|penalty|own.?goal/i.test(String(get(ev,"event_type","type"))));content.innerHTML=`<div class="stadium-backdrop" id="stadiumBackdrop"><div class="modal-eyebrow">${esc(competition(m))} · ${esc(get(m,"stage","round")||status(m))}</div><h2 id="modalTitle">${esc(t.home)} <em>vs</em> ${esc(t.away)}</h2><div class="detail-score">${hs!==""?esc(hs):"—"}<span>:</span>${as!==""?esc(as):"—"}</div><div class="stadium-name">${esc(stadium||"Estadio no informado")}${city?` · ${esc(city)}`:""}</div></div><div class="detail-teams"><span>${teamLogo(t.homeLogo,t.home,t.homeId)}${esc(t.home)}</span><span>${teamLogo(t.awayLogo,t.away,t.awayId)}${esc(t.away)}</span></div><div class="events-list"><h3>Goles y eventos</h3>${goalEvents.length?goalEvents.sort((a,b)=>String(get(a,"minute")||"").localeCompare(String(get(b,"minute")||""),undefined,{numeric:true})).map(ev=>{const side=get(ev,"team_side");const team=side==="home"?t.home:side==="away"?t.away:"";return `<div class="event-row goal-row"><span>${esc(get(ev,"minute","time")||"·")}</span><b>${esc(get(ev,"player_name","player","name")||"Gol")}</b><span>${esc(team)}${get(ev,"extra_info")?` · ${esc(get(ev,"extra_info"))}`:""}</span></div>`;}).join(""):`<p class="muted">No hay goleadores informados para este partido.</p>`}${events.filter(ev=>!/goal|penalty|own.?goal/i.test(String(get(ev,"event_type","type")))).map(ev=>`<div class="event-row"><span>${esc(get(ev,"minute","time")||"·")}</span><b>${esc(get(ev,"player_name","player","name")||"Evento")}</b><span>${esc(String(get(ev,"event_type","type")||"").replaceAll("_"," "))}</span></div>`).join("")}</div><div class="match-extra"><span>Entrenadores</span><b>${esc(get(m,"home_coach")||"—")} · ${esc(get(m,"away_coach")||"—")}</b></div><button class="primary-btn stats-btn" id="loadStats">Ver estadísticas</button><div id="statsBox"></div>`;if(stadium)loadStadiumImage(stadium,city,$("#stadiumBackdrop"));
      watchBrokenLogos(content);
      $("#loadStats")?.addEventListener("click",async()=>{const box=$("#statsBox"); box.innerHTML=`<span class="spinner"></span>`; try {const d=await call("get_match",{match_id:Number(id),include:["stats"]}); const stats=d?.fixture?.stats||d?.match?.stats||d?.stats?.data||d?.stats||d?.fixture?.statistics||null; box.innerHTML=renderStats(stats,d?.fixture||d?.match||m);}catch(e){box.innerHTML=`<p class="muted">${esc(e.message)}</p>`;}});
    } catch(e) { content.innerHTML=`<div class="error-state"><b>No se pudo cargar el detalle</b><span>${esc(e.message)}</span></div>`; }
  }
  function bindGroupButtons(area){$$(".details-btn",area).forEach(b=>b.addEventListener("click",()=>showDetails(b.dataset.detail)));$$(".competition-title",area).forEach(b=>b.addEventListener("click",()=>{const id=b.dataset.leagueId;if(id)openLeague(id,b.dataset.league);}));}
  function openLeague(id,name){$("#leagueModal").classList.remove("hidden");loadLeagueTools({id,name});}
  function renderStats(stats,fixture){if(typeof stats==="string"||!stats||typeof stats!=="object")return `<p class="muted">Las estadísticas no están disponibles para este partido.</p>`;const data=stats.data||stats,home=data.home||{},away=data.away||{};const labels={shots:"Remates",shots_on_target:"Al arco",shots_off_target:"Desviados",fouls:"Faltas",total_passes:"Pases",pass_accuracy:"Precisión de pase",tackles:"Entradas",tackle_success:"Entradas ganadas",saves:"Atajadas",yellow_cards:"Amarillas",red_cards:"Rojas",corners:"Córners",offsides:"Offside"};const rows=Object.keys(labels).filter(k=>home[k]!==undefined||away[k]!==undefined);if(!rows.length)return `<p class="muted">Las estadísticas no están disponibles para este partido.</p>`;const names=teams(fixture);return `<div class="stats-table"><div class="stats-row stats-head"><b>${esc(names.home||"Local")}</b><span>ESTADÍSTICA</span><b>${esc(names.away||"Visitante")}</b></div>${rows.map(k=>`<div class="stats-row"><b>${esc(home[k]??"—")}${k.includes("accuracy")||k.includes("success")?"%":""}</b><span>${labels[k]}</span><b>${esc(away[k]??"—")}${k.includes("accuracy")||k.includes("success")?"%":""}</b></div>`).join("")}</div>`;}
  async function loadStadiumImage(stadium,city,node){const key=stadium+"|"+city;if(state.stadiumCache.has(key)){const u=state.stadiumCache.get(key);if(u)node.style.setProperty("--stadium-image",`url("${u}")`);return;}try{const query=`"${stadium}" stadium ${city||""}`;const url="https://commons.wikimedia.org/w/api.php?"+new URLSearchParams({action:"query",generator:"search",gsrsearch:query,gsrnamespace:"6",gsrlimit:"1",prop:"imageinfo",iiprop:"url|extmetadata",iiurlwidth:"1000",format:"json",origin:"*"});const response=await fetch(url);if(!response.ok)throw Error();const json=await response.json();const page=Object.values(json.query?.pages||{})[0];const info=page?.imageinfo?.[0]||{},img=info.thumburl||info.url||"";const safe=safeUrl(img);state.stadiumCache.set(key,safe==="#"?"":safe);if(safe!=="#"&&node.isConnected){node.style.setProperty("--stadium-image",`url("${safe}")`);const credit=document.createElement("small");credit.className="photo-credit";const raw=info.extmetadata?.Artist?.value||info.extmetadata?.LicenseShortName?.value||"Wikimedia Commons";credit.textContent=raw.replace(/<[^>]*>/g," ").replace(/\s+/g," ").trim().slice(0,110);const link=document.createElement("a");link.href=safeUrl("https://commons.wikimedia.org/wiki/"+encodeURIComponent(page.title||""));link.target="_blank";link.rel="noopener noreferrer";link.textContent="Foto / licencia";credit.append(" · ",link);node.append(credit);}}catch{state.stadiumCache.set(key,"");}}
  async function searchLeagues(query,target) {
    const token=++searchRequest; const box=$(target); if(!query||query.trim().length<2){box.innerHTML=`<div class="search-state">Escribí al menos 2 caracteres para buscar ligas o clubes.</div>`;return;}
    box.innerHTML=`<div class="search-state"><span class="spinner"></span> Buscando ligas y clubes…</div>`;
    try {
      const [leagueResult,teamResult]=await Promise.allSettled([call("find_leagues",{query:query.trim()}),call("find_teams",{query:query.trim(),limit:15})]);
      if(token!==searchRequest)return;
      const leagues=leagueResult.status==="fulfilled"?arr(leagueResult.value):[], teamsFound=teamResult.status==="fulfilled"?arr(teamResult.value):[];
      if(!leagues.length&&!teamsFound.length){const error=leagueResult.status==="rejected"&&teamResult.status==="rejected"?leagueResult.reason.message:"No encontré ligas ni clubes. Probá con otro nombre.";box.innerHTML=`<div class="search-state">${esc(error)}</div>`;return;}
      box.innerHTML=`${leagues.length?`<div class="search-label">LIGAS Y COPAS</div>${leagues.slice(0,10).map(l=>{const id=get(l,"league_id","id"),name=get(l,"name","league_name","title"),country=get(l,"country","zone","league_geo");return `<button class="league-option" data-kind="league" data-league-id="${esc(id)}" data-league-name="${esc(name)}"><span class="competition-emblem">✦</span><span><b>${esc(name)}</b><small>${esc(country)}${l.format?` · ${esc(l.format)}`:""}</small></span><i>›</i></button>`;}).join("")}`:""}${teamsFound.length?`<div class="search-label">CLUBES</div>${teamsFound.slice(0,10).map(t=>`<div class="team-result"><button class="league-option team-option" data-kind="team" data-team-id="${esc(get(t,"team_id","id"))}" data-team-name="${esc(get(t,"name","team_name"))}"><span class="competition-emblem">⚽</span><span><b>${esc(get(t,"name","team_name"))}</b><small>${esc(get(t,"country","geo"))}${get(t,"league_name")?` · ${esc(get(t,"league_name"))}`:""}</small></span><i>›</i></button><button class="favorite-toggle" data-team-id="${esc(get(t,"team_id","id"))}" data-team-name="${esc(get(t,"name","team_name"))}" aria-pressed="${isFavorite(get(t,"team_id","id"))}" aria-label="${isFavorite(get(t,"team_id","id"))?'Quitar':'Guardar'} ${esc(get(t,"name","team_name"))} ${isFavorite(get(t,"team_id","id"))?'de':'en'} favoritos">${isFavorite(get(t,"team_id","id"))?'★':'☆'}</button></div>`).join("")}`:""}`;
      $$(".league-option",box).forEach(b=>b.addEventListener("click",async()=>{
        if(b.dataset.kind==="league"){
          state.league={id:b.dataset.leagueId,name:b.dataset.leagueName};state.clubMatches=null;state.clubName="";if(target==="#leagueResults"){$("#leagueQuery").value=state.league.name;$("#clearFilter").classList.remove("hidden");$("#leagueResults").innerHTML="";setView("scores");loadScores();}else{box.innerHTML="";loadLeagueTools(state.league);}return;
        }
        selectTeam(b.dataset.teamId,b.dataset.teamName);
      }));
      $$(".favorite-toggle",box).forEach(b=>b.addEventListener("click",()=>saveFavorite(b.dataset.teamId,b.dataset.teamName)));
      if(leagueResult.status==="rejected"||teamResult.status==="rejected")console.warn("Parte de la búsqueda falló",leagueResult.reason||teamResult.reason);
    } catch(e) { box.innerHTML=`<div class="search-state error-text">${esc(e.message)}</div>`; }
  }
  function tableRows(rows){return rows.map((r,i)=>{const team=get(r,"team","club"),name=label(team)||label(get(r,"team_name","name"));const gd=get(r,"goal_difference","gd");return `<tr><td>${esc(get(r,"position","rank")||i+1)}</td><td>${esc(name||"—")}</td><td><b>${esc(get(r,"points","pts")??"—")}</b></td><td>${esc(get(r,"played","matches_played","games")??"—")}</td><td>${esc(gd??"—")}</td></tr>`;}).join("");}
  async function loadLeagueTools(league) {
    const box=$("#tablesContent"); box.innerHTML=`<div class="loading-card glass"><span class="spinner"></span><span>Cargando datos de ${esc(league.name)}…</span></div>`;
    try { const [table,scorers]=await Promise.allSettled([call("get_standings",{league_id:Number(league.id)}),call("get_top_players",{league_id:Number(league.id),category:"scorers",limit:10})]);
      const result=table.status==="fulfilled"?table.value:null, players=scorers.status==="fulfilled"?arr(scorers.value):[];
      const groups=Array.isArray(result?.groups)?result.groups.map((g,i)=>({name:g.name||`Grupo ${String.fromCharCode(65+i)}`,rows:arr(g.data||g.standings||g.table)})).filter(g=>g.rows.length):[];
      const flatRows=arr(result?.data||result?.standings||result?.table||result);
      const tableUnavailable=table.status==="rejected"?esc(table.reason.message):"Tabla no disponible para esta competición.";
      let positionHtml=groups.length?groups.map(g=>`<section class="group-table"><h4>${esc(g.name)}</h4><div class="table-scroll"><table><thead><tr><th>#</th><th>Equipo</th><th>PTS</th><th>PJ</th><th>DG</th></tr></thead><tbody>${tableRows(g.rows)}</tbody></table></div></section>`).join(""):flatRows.length?`<div class="table-scroll"><table><thead><tr><th>#</th><th>Equipo</th><th>PTS</th><th>PJ</th><th>DG</th></tr></thead><tbody>${tableRows(flatRows)}</tbody></table></div>`:`<p class="muted">${tableUnavailable}</p>`;
      let html=`<div class="tables-heading"><div><div class="eyebrow">${esc(result?.season||"COMPETICIÓN SELECCIONADA")}${result?.format?` · ${esc(result.format)}`:""}</div><h3>${esc(league.name)}</h3></div></div><div class="tables-grid"><div class="table-card glass"><h3>${groups.length?"Posiciones por grupo":"Posiciones"}</h3>${positionHtml}</div>`;
      html+=`<div class="table-card glass"><h3>Goleadores</h3>${players.length?players.map((p,i)=>`<div class="player-row"><span class="player-rank">${i+1}</span><span class="player-avatar">${esc(String(get(p,"name","player_name")||"?").charAt(0))}</span><span class="player-name"><b>${esc(get(p,"name","player_name","player"))}</b><small>${esc(label(get(p,"team_name","team")))}</small></span><strong>${esc(get(p,"goals","score","value")??"—")}<small>GOL</small></strong></div>`).join(""):`<p class="muted">${scorers.status==="rejected"?esc(scorers.reason.message):"Goleadores no disponibles para esta competición."}</p>`}</div></div>`;
      box.innerHTML=html;
    } catch(e) { box.innerHTML=`<div class="error-state glass"><b>No se pudieron cargar los datos</b><span>${esc(e.message)}</span></div>`; }
  }
  function setView(view) { if(view!=="games")window.GialloGames?.pause(); state.view=view; ["scores","games"].forEach(v=>{$("#"+v+"View")?.classList.toggle("hidden",v!==view);}); $$(".nav-item").forEach(b=>b.classList.toggle("active",b.dataset.view===view)); $(".main-nav").classList.remove("open"); }
  function init() {
    const config=window.GIALLO_CONFIG||{}, ig=$("#instagramLink"); if(config.instagramUrl && safeUrl(config.instagramUrl)!=="#"){ig.href=safeUrl(config.instagramUrl);ig.classList.remove("hidden");}
    $("#authButton").addEventListener("click",openAuth);$("#authClose").addEventListener("click",()=>$("#authModal").classList.add("hidden"));$("#authBackdrop").addEventListener("click",()=>$("#authModal").classList.add("hidden"));$("#authSwitch").addEventListener("click",()=>{authMode=authMode==="signin"?"signup":"signin";$("#authSwitch").textContent=authMode==="signup"?"Ya tengo cuenta":"Crear cuenta";openAuth();});$("#authForm").addEventListener("submit",async e=>{e.preventDefault();if(!authReady()){openAuth();return;}const email=$("#authEmail").value.trim(),password=$("#authPassword").value,submit=$("#authSubmit"),message=$("#authMessage");submit.disabled=true;message.textContent="Conectando…";try{const result=authMode==="signup"?await authClient.auth.signUp({email,password}):await authClient.auth.signInWithPassword({email,password});if(result.error)throw result.error;if(authMode==="signup"&&!result.data.session){message.textContent="Revisá tu email para confirmar la cuenta y después iniciá sesión.";}else{await syncAuthSession(result.data.session);openAuth();}}catch(error){message.textContent=error?.message||"No se pudo completar el acceso. Probá de nuevo.";}finally{submit.disabled=false;}});$("#authLogout").addEventListener("click",async()=>{if(!authClient)return;const {error}=await authClient.auth.signOut();if(error){$("#authMessage").textContent="No se pudo cerrar sesión. Probá de nuevo.";return;}await syncAuthSession(null);openAuth();});
    if(authReady()){authClient=window.supabase.createClient(config.supabaseUrl,config.supabaseAnonKey);authClient.auth.getSession().then(({data})=>syncAuthSession(data.session));authClient.auth.onAuthStateChange((_event,session)=>setTimeout(()=>syncAuthSession(session),0));}
    $$(".nav-item").forEach(b=>b.addEventListener("click",()=>{setView(b.dataset.view);if(b.dataset.view==="games")window.GialloGames?.init();}));
    $("#matchDate").value=state.date; $("#matchDate").addEventListener("change",e=>{state.date=e.target.value||localDate();loadScores();});
    $("#prevDate").addEventListener("click",()=>{const d=new Date(state.date+"T12:00:00Z");d.setUTCDate(d.getUTCDate()-1);state.date=d.toISOString().slice(0,10);loadScores();});
    $("#nextDate").addEventListener("click",()=>{const d=new Date(state.date+"T12:00:00Z");d.setUTCDate(d.getUTCDate()+1);state.date=d.toISOString().slice(0,10);loadScores();});
    $("#todayBtn").addEventListener("click",()=>{state.date=localDate();loadScores();}); $("#refreshBtn").addEventListener("click",loadScores);
    $("#liveOnly").addEventListener("click",()=>{state.liveOnly=!state.liveOnly;$("#liveOnly").classList.toggle("active",state.liveOnly);renderGroups(state.liveOnly?state.matches.filter(isLive):state.matches,$("#matchesArea"));$$(".details-btn").forEach(b=>b.addEventListener("click",()=>showDetails(b.dataset.detail))); $$(".competition-title").forEach(b=>b.addEventListener("click",()=>{if(b.dataset.leagueId)openLeague(b.dataset.leagueId,b.dataset.league);}));});
    $("#showAll").addEventListener("click",()=>{state.liveOnly=false;$("#liveOnly").classList.remove("active");renderGroups(state.matches,$("#matchesArea"));$$(".details-btn").forEach(b=>b.addEventListener("click",()=>showDetails(b.dataset.detail))); $$(".competition-title").forEach(b=>b.addEventListener("click",()=>{if(b.dataset.leagueId)openLeague(b.dataset.leagueId,b.dataset.league);}));});
    let leagueSearchTimer;$("#leagueSearchBtn").addEventListener("click",()=>searchLeagues($("#leagueQuery").value.trim(),"#leagueResults"));$("#leagueQuery").addEventListener("input",e=>{clearTimeout(leagueSearchTimer);const q=e.target.value.trim();searchRequest++;if(q.length<2){$("#leagueResults").innerHTML="";return;}leagueSearchTimer=setTimeout(()=>searchLeagues(q,"#leagueResults"),350);});$("#leagueQuery").addEventListener("keydown",e=>{if(e.key==="Enter"){clearTimeout(leagueSearchTimer);searchLeagues(e.target.value.trim(),"#leagueResults");}});
    $("#clearFilter").addEventListener("click",()=>{searchRequest++;state.league=null;state.clubMatches=null;state.clubName="";$("#leagueQuery").value="";$("#clearFilter").classList.add("hidden");loadScores();});
    $("#leagueModalClose").addEventListener("click",()=>$("#leagueModal").classList.add("hidden")); $("[data-close-league]").addEventListener("click",()=>$("#leagueModal").classList.add("hidden"));
    $("#modalClose").addEventListener("click",()=>$("#matchModal").classList.add("hidden")); $("#matchBackdrop").addEventListener("click",()=>$("#matchModal").classList.add("hidden")); document.addEventListener("keydown",e=>{if(e.key==="Escape"){$("#matchModal").classList.add("hidden");$("#leagueModal").classList.add("hidden");}});
    $("#menuToggle").addEventListener("click",()=>$(".main-nav").classList.toggle("open"));
    renderFavorites(); loadScores(); setInterval(()=>{if(state.view==="scores"&&document.visibilityState==="visible")loadScores(true);},60_000);
    if("serviceWorker" in navigator)navigator.serviceWorker.register("/sw.js").catch(()=>{});
  }
  document.addEventListener("DOMContentLoaded",init);
})();
