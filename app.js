(() => {
  const $ = (q, root=document) => root.querySelector(q);
  const $$ = (q, root=document) => [...root.querySelectorAll(q)];
  const API = "/api/football";
  const state = { date: localDate(), liveOnly: false, league: null, matches: [], live: [], view: "scores", toastTimer: null, game: null };
  function localDate(d=new Date()) { const x=new Date(d.getTime()-d.getTimezoneOffset()*60000); return x.toISOString().slice(0,10); }
  function esc(v="") { return String(v).replace(/[&<>"']/g, c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c])); }
  function safeUrl(v) { try { const u=new URL(v); return ["https:","http:"].includes(u.protocol) ? u.href : "#"; } catch { return "#"; } }
  function toast(message) { const t=$("#toast"); t.textContent=message; t.classList.add("show"); clearTimeout(state.toastTimer); state.toastTimer=setTimeout(()=>t.classList.remove("show"),3600); }
  async function call(tool,args={}) {
    const response=await fetch(API,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({tool,args})});
    const payload=await response.json().catch(()=>({error:"Respuesta inválida del servidor."}));
    if(!response.ok || !payload.ok) throw new Error(payload.error||`Error ${response.status}`);
    return unpack(payload.data);
  }
  function unpack(result) {
    if(result?.isError) throw new Error((result.content||[]).map(x=>x.text||"").join(" ")||"SportAPI informó un error.");
    const text=(result?.content||[]).filter(x=>x.type==="text").map(x=>x.text).join("\n");
    if(text) { try { return JSON.parse(text); } catch { return {message:text}; } }
    return result;
  }
  function arr(data) {
    if(Array.isArray(data)) return data;
    if(!data||typeof data!=="object") return [];
    for(const k of ["matches","fixtures","data","results","leagues","standings","table","players"]) if(Array.isArray(data[k])) return data[k];
    if(data.result && typeof data.result==="object") return arr(data.result);
    return [];
  }
  function get(obj,...keys) { for(const k of keys) if(obj?.[k]!==undefined&&obj[k]!==null) return obj[k]; return ""; }
  function teams(m) { const hv=get(m,"home_team","home_name","home","team_home","local"), av=get(m,"away_team","away_name","away","team_away","visitor"); const home=typeof hv==="object"?get(hv,"name","team_name","short_name","title"):hv, away=typeof av==="object"?get(av,"name","team_name","short_name","title"):av; return {home,away,homeLogo:get(m,"home_logo","home_badge","home_image")||get(hv,"logo","badge","crest","image"),awayLogo:get(m,"away_logo","away_badge","away_image")||get(av,"logo","badge","crest","image")}; }
  function status(m) { return String(get(m,"status","state","match_status")||"Scheduled"); }
  function isLive(m) { return /live|1h|2h|ht|in.?play|playing/i.test(status(m)); }
  function scores(m) { let home=get(m,"home_score","score_home","home_goals"), away=get(m,"away_score","score_away","away_goals"); const raw=get(m,"score","scores"); if((home===""||away==="")&&typeof raw==="string"){const match=raw.match(/(\d+)\s*[-–:]\s*(\d+)/); if(match){home=match[1];away=match[2];}} else if((home===""||away==="")&&raw&&typeof raw==="object"){home=home!==""?home:get(raw,"home","home_score");away=away!==""?away:get(raw,"away","away_score");} return [home,away]; }
  function scoreText(m) { const [h,a]=scores(m); return h!==""&&a!==""?`${esc(h)} <i>:</i> ${esc(a)}`:"— <i>:</i> —"; }
  function competition(m) { const c=get(m,"league_name","competition","league","tournament"); return (typeof c==="object"?get(c,"name","league_name","title"):c)||"Fútbol"; }
  function minute(m) { const v=get(m,"minute","elapsed","time"); if(v==="") return ""; const text=String(v); return /\d/.test(text)?text.replace(/'$/,'')+"′":text; }
  function badge(m) { const s=status(m); if(isLive(m)) return `<span class="match-status live"><i></i>${esc(minute(m)||s.toUpperCase())}</span>`; if(/FT|AET|PENS|finished|ended/i.test(s)) return `<span class="match-status">${esc(s.toUpperCase())}</span>`; return `<span class="match-status upcoming">${esc(s)}</span>`; }
  function teamLogo(src,name) { const initials=String(name||"?").split(/\s+/).slice(0,2).map(x=>x[0]).join("").toUpperCase(); const image=safeUrl(src); return image!=="#"?`<img class="team-logo" src="${esc(image)}" data-initials="${esc(initials)}" alt="" loading="lazy">`:`<span class="team-fallback">${esc(initials)}</span>`; }
  function watchBrokenLogos(root) { $$("img.team-logo",root).forEach(img=>img.addEventListener("error",()=>{const fallback=document.createElement("span");fallback.className="team-fallback";fallback.textContent=img.dataset.initials||"?";img.replaceWith(fallback);},{once:true})); }
  function groupMatches(matches) {
    const groups=new Map(); for(const m of matches) { const key=competition(m)||"Fútbol"; if(!groups.has(key)) groups.set(key,[]); groups.get(key).push(m); }
    return [...groups.entries()];
  }
  function renderMatch(m) {
    const t=teams(m), id=get(m,"match_id","id","fixture_id"), hs=String(get(m,"home_short","home_team_short")||t.home), as=String(get(m,"away_short","away_team_short")||t.away);
    return `<article class="match-card glass" data-match-id="${esc(id)}"><div class="match-top"><span class="match-comp">${esc(competition(m))}</span>${badge(m)}<button class="details-btn" data-detail="${esc(id)}">Detalle ↗</button></div><div class="match-body"><div class="team home-team">${teamLogo(t.homeLogo,t.home)}<span>${esc(hs)}</span></div><div class="match-score">${scoreText(m)}<small>${esc(get(m,"stage","round")||status(m))}</small></div><div class="team away-team"><span>${esc(as)}</span>${teamLogo(t.awayLogo,t.away)}</div></div><div class="match-bottom"><span>${esc(get(m,"venue","stadium")||"Partido")}</span><span class="match-id">${id?"#"+esc(id):""}</span></div></article>`;
  }
  function renderGroups(matches,container) {
    const groups=groupMatches(matches); if(!matches.length) { container.innerHTML=`<div class="empty-state glass"><div class="empty-ball">⚽</div><b>No hay partidos para mostrar</b><span>Probá con otra fecha o quitá el filtro de competición.</span></div>`; return; }
    container.innerHTML=groups.map(([name,items])=>`<div class="competition-group"><div class="competition-heading"><span class="competition-emblem">✦</span><b>${esc(name)}</b><span class="competition-count">${items.length} ${items.length===1?"partido":"partidos"}</span><i></i></div><div class="match-grid">${items.map(renderMatch).join("")}</div></div>`).join("");
    watchBrokenLogos(container);
  }
  async function loadScores() {
    const area=$("#matchesArea"); area.innerHTML=`<div class="loading-card glass"><span class="spinner"></span><span>Consultando SportAPI…</span></div>`;
    $("#matchDate").value=state.date;
    const args={date:state.date}; if(state.league?.id) args.league_id=Number(state.league.id);
    try {
      const [dayResult,liveResult]=await Promise.allSettled([call("get_matches",args),call("get_live_matches",state.league?.id?{league_id:Number(state.league.id)}:{})]);
      if(dayResult.status==="rejected" && liveResult.status==="rejected") throw dayResult.reason;
      let day=dayResult.status==="fulfilled"?arr(dayResult.value):[];
      let live=liveResult.status==="fulfilled"?arr(liveResult.value):[];
      state.live=live;
      const merged=[], seen=new Set();
      [...live,...day].forEach(m=>{const id=get(m,"match_id","id","fixture_id"); if(id!==""){if(seen.has(String(id))) return; seen.add(String(id));} merged.push(m);});
      state.matches=merged;
      const actualLive=state.matches.filter(isLive); $("#liveCount").textContent=actualLive.length;
      $("#liveBanner").classList.toggle("hidden",!actualLive.length);
      $("#liveOnly").classList.toggle("active",state.liveOnly);
      const matches=state.liveOnly?actualLive:state.matches;
      renderGroups(matches,area);
      $$(".details-btn",area).forEach(b=>b.addEventListener("click",()=>showDetails(b.dataset.detail)));
      if(dayResult.status==="rejected") toast("Mostré los partidos en vivo; no se pudo cargar el calendario de la fecha.");
      if(liveResult.status==="rejected") console.warn("No se pudo consultar get_live_matches",liveResult.reason);
    } catch(e) {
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
      content.innerHTML=`<div class="modal-eyebrow">${esc(competition(m))} · ${esc(get(m,"stage","round")||status(m))}</div><h2 id="modalTitle">${esc(t.home)} <em>vs</em> ${esc(t.away)}</h2><div class="detail-score">${hs!==""?esc(hs):"—"}<span>:</span>${as!==""?esc(as):"—"}</div><div class="detail-teams"><span>${teamLogo(t.homeLogo,t.home)}${esc(t.home)}</span><span>${teamLogo(t.awayLogo,t.away)}${esc(t.away)}</span></div><div class="events-list"><h3>Eventos del partido</h3>${events.length?events.map(ev=>`<div class="event-row"><span>${esc(get(ev,"minute","time")||"·")}</span><b>${esc(get(ev,"player_name","player","name")||"Evento")}</b><span>${esc(String(get(ev,"event_type","type")||"").replaceAll("_"," "))}</span></div>`).join(""):`<p class="muted">No hay eventos disponibles para este partido.</p>`}</div><div class="match-extra"><span>Estadio</span><b>${esc(get(m,"venue","stadium")||"No disponible")}</b><span>Entrenadores</span><b>${esc(get(m,"home_coach")||"—")} · ${esc(get(m,"away_coach")||"—")}</b></div><button class="primary-btn stats-btn" id="loadStats">Ver estadísticas <span>↗</span></button><div id="statsBox"></div>`;
      watchBrokenLogos(content);
      $("#loadStats")?.addEventListener("click",async()=>{const box=$("#statsBox"); box.innerHTML=`<span class="spinner"></span>`; try {const d=await call("get_match",{match_id:Number(id),include:["stats"]}); const stats=d?.match?.stats||d?.stats||d?.match?.statistics||null; box.innerHTML=stats?`<pre class="stats-json">${esc(JSON.stringify(stats,null,2))}</pre>`:`<p class="muted">SportAPI no informó estadísticas para este partido.</p>`;}catch(e){box.innerHTML=`<p class="muted">${esc(e.message)}</p>`;}});
    } catch(e) { content.innerHTML=`<div class="error-state"><b>No se pudo cargar el detalle</b><span>${esc(e.message)}</span></div>`; }
  }
  async function searchLeagues(query,target) {
    const box=$(target); box.innerHTML=`<div class="search-state"><span class="spinner"></span> Buscando competiciones…</div>`;
    try {const data=await call("find_leagues",query?{query}:{}); const list=arr(data); if(!list.length) { box.innerHTML=`<div class="search-state">No encontré competiciones para esa búsqueda.</div>`;return; }
      box.innerHTML=list.slice(0,15).map(l=>{const id=get(l,"league_id","id");const name=get(l,"name","league_name","title");const country=get(l,"country","zone","league_geo");return `<button class="league-option" data-league-id="${esc(id)}" data-league-name="${esc(name)}"><span class="competition-emblem">✦</span><span><b>${esc(name)}</b><small>${esc(country)}</small></span><i>›</i></button>`;}).join("");
      $$(".league-option",box).forEach(b=>b.addEventListener("click",()=>{state.league={id:b.dataset.leagueId,name:b.dataset.leagueName}; if(target==="#leagueResults"){ $("#leagueQuery").value=state.league.name; $("#clearFilter").classList.remove("hidden"); $("#leagueResults").innerHTML=""; setView("scores"); loadScores(); }else{ box.innerHTML=""; loadLeagueTools(state.league); }}));
    } catch(e) { box.innerHTML=`<div class="search-state error-text">${esc(e.message)}</div>`; }
  }
  async function loadLeagueTools(league) {
    const box=$("#tablesContent"); box.innerHTML=`<div class="loading-card glass"><span class="spinner"></span><span>Cargando datos de ${esc(league.name)}…</span></div>`;
    try { const [table,scorers]=await Promise.allSettled([call("get_standings",{league_id:Number(league.id)}),call("get_top_players",{league_id:Number(league.id),category:"scorers",limit:10})]);
      const rows=table.status==="fulfilled"?arr(table.value):[], players=scorers.status==="fulfilled"?arr(scorers.value):[];
      let html=`<div class="tables-heading"><div><div class="eyebrow">COMPETICIÓN SELECCIONADA</div><h3>${esc(league.name)}</h3></div><button class="refresh-btn" id="leagueMatchesBtn">Ver sus partidos ↗</button></div><div class="tables-grid">`;
      html+=`<div class="table-card glass"><h3>Posiciones</h3>${rows.length?`<div class="table-scroll"><table><thead><tr><th>#</th><th>Equipo</th><th>PTS</th><th>PJ</th><th>DG</th></tr></thead><tbody>${rows.map((r,i)=>`<tr><td>${esc(get(r,"position","rank")||i+1)}</td><td>${esc(get(r,"team_name","team","name"))}</td><td><b>${esc(get(r,"points","pts"))}</b></td><td>${esc(get(r,"played","matches_played","games"))}</td><td>${esc(get(r,"goal_difference","gd"))}</td></tr>`).join("")}</tbody></table></div>`:`<p class="muted">${table.status==="rejected"?esc(table.reason.message):"Tabla no disponible para esta competición."}</p>`}</div>`;
      html+=`<div class="table-card glass"><h3>Goleadores</h3>${players.length?players.map((p,i)=>`<div class="player-row"><span class="player-rank">${i+1}</span><span class="player-avatar">${esc(String(get(p,"name","player_name")||"?").charAt(0))}</span><span class="player-name"><b>${esc(get(p,"name","player_name","player"))}</b><small>${esc(get(p,"team_name","team"))}</small></span><strong>${esc(get(p,"goals","score","value"))}<small>GOL</small></strong></div>`).join(""):`<p class="muted">${scorers.status==="rejected"?esc(scorers.reason.message):"Goleadores no disponibles para esta competición."}</p>`}</div></div>`;
      box.innerHTML=html; $("#leagueMatchesBtn")?.addEventListener("click",()=>{state.league=league;$("#leagueQuery").value=league.name;$("#clearFilter").classList.remove("hidden");setView("scores");loadScores();});
    } catch(e) { box.innerHTML=`<div class="error-state glass"><b>No se pudieron cargar los datos</b><span>${esc(e.message)}</span></div>`; }
  }
  function setView(view) { state.view=view; ["scores","standings","game"].forEach(v=>{$("#"+v+"View")?.classList.toggle("hidden",v!==view);}); $$(".nav-item").forEach(b=>b.classList.toggle("active",b.dataset.view===view)); $(".main-nav").classList.remove("open"); }
  function initGame() { state.game={round:0,player:0,keeper:0,over:false}; updateGame(); $("#keeper").style.transform="translateX(-50%)"; $("#playAgain").classList.add("hidden"); $("#gameHint").textContent="Tocá una zona del arco para patear."; $("#gameStatus").textContent="Prepará la tanda"; $("#gameBall").classList.add("hidden"); }
  function updateGame() { const g=state.game; $("#playerScore").textContent=g.player; $("#keeperScore").textContent=g.keeper; $("#gameRound").textContent=g.over?"TANDA FINALIZADA":`RONDA ${Math.min(g.round+1,5)} / 5`; }
  function takeShot(shot) {
    const g=state.game; if(g.over) return;
    const keeper=["left","center","right"][Math.floor(Math.random()*3)], ball=$("#gameBall"), glove=$("#keeper");
    const x={left:"-50%",center:"-50%",right:"-50%"}; glove.style.transform=`translateX(${keeper==="left"?"-125%":keeper==="right"?"25%":"-50%"}) rotate(${keeper==="left"?"-22deg":keeper==="right"?"22deg":"0deg"})`;
    ball.classList.remove("hidden"); ball.className=`game-ball ball-${shot}`;
    g.round++; const goal=keeper!==shot; if(goal) g.player++; else g.keeper++; updateGame();
    $("#gameStatus").textContent=goal?"¡GOLAZO! ⚽":"¡ATAJÓ! 🧤";
    $("#gameHint").textContent=goal?"La mandaste al fondo. ¡Bien pateado!":"El arquero te leyó el remate.";
    if(g.round>=5) {g.over=true;const outcome=g.player>g.keeper?"¡COPA PARA VOS! 🏆":g.player===g.keeper?"¡EMPATE! A penales otra vez":"El arquero se quedó con la tanda"; $("#gameStatus").textContent=outcome;$("#gameHint").textContent=`Resultado final: ${g.player} a ${g.keeper}.`;$("#playAgain").classList.remove("hidden");}
  }
  function init() {
    const config=window.GIALLO_CONFIG||{}, ig=$("#instagramLink"); if(config.instagramUrl){ig.href=safeUrl(config.instagramUrl); if(ig.href==="#") ig.addEventListener("click",e=>{e.preventDefault();toast("Agregá el link de Instagram en app-config.js antes de publicar.");});} else {ig.href="#";ig.addEventListener("click",e=>{e.preventDefault();toast("Falta agregar tu link de Instagram en app-config.js.");});}
    $$(".nav-item").forEach(b=>b.addEventListener("click",()=>{setView(b.dataset.view);if(b.dataset.view==="standings")$("#tableLeagueQuery").focus({preventScroll:true});}));
    $("#matchDate").value=state.date; $("#matchDate").addEventListener("change",e=>{state.date=e.target.value||localDate();loadScores();});
    $("#prevDate").addEventListener("click",()=>{const d=new Date(state.date+"T12:00:00");d.setDate(d.getDate()-1);state.date=localDate(d);loadScores();});
    $("#nextDate").addEventListener("click",()=>{const d=new Date(state.date+"T12:00:00");d.setDate(d.getDate()+1);state.date=localDate(d);loadScores();});
    $("#todayBtn").addEventListener("click",()=>{state.date=localDate();loadScores();}); $("#refreshBtn").addEventListener("click",loadScores);
    $("#liveOnly").addEventListener("click",()=>{state.liveOnly=!state.liveOnly;$("#liveOnly").classList.toggle("active",state.liveOnly);renderGroups(state.liveOnly?state.matches.filter(isLive):state.matches,$("#matchesArea"));$$(".details-btn").forEach(b=>b.addEventListener("click",()=>showDetails(b.dataset.detail)));});
    $("#showAll").addEventListener("click",()=>{state.liveOnly=false;$("#liveOnly").classList.remove("active");renderGroups(state.matches,$("#matchesArea"));$$(".details-btn").forEach(b=>b.addEventListener("click",()=>showDetails(b.dataset.detail)));});
    $("#leagueSearchBtn").addEventListener("click",()=>searchLeagues($("#leagueQuery").value.trim(),"#leagueResults")); $("#leagueQuery").addEventListener("keydown",e=>{if(e.key==="Enter")searchLeagues(e.target.value.trim(),"#leagueResults");});
    $("#clearFilter").addEventListener("click",()=>{state.league=null;$("#leagueQuery").value="";$("#clearFilter").classList.add("hidden");loadScores();});
    $("#tableLeagueSearchBtn").addEventListener("click",()=>searchLeagues($("#tableLeagueQuery").value.trim(),"#leagueChoices")); $("#tableLeagueQuery").addEventListener("keydown",e=>{if(e.key==="Enter")searchLeagues(e.target.value.trim(),"#leagueChoices");}); $("#backScores").addEventListener("click",()=>setView("scores"));
    $$(".shot-zone").forEach(b=>b.addEventListener("click",()=>takeShot(b.dataset.shot))); $("#playAgain").addEventListener("click",initGame);
    $("#modalClose").addEventListener("click",()=>$("#matchModal").classList.add("hidden")); $(".modal-backdrop").addEventListener("click",()=>$("#matchModal").classList.add("hidden")); document.addEventListener("keydown",e=>{if(e.key==="Escape")$("#matchModal").classList.add("hidden");});
    $("#menuToggle").addEventListener("click",()=>$(".main-nav").classList.toggle("open"));
    initGame(); loadScores(); setInterval(()=>{if(state.view==="scores")loadScores();},60000);
  }
  document.addEventListener("DOMContentLoaded",init);
})();
