import { SKINS } from "/skins.js";
import {
  auth, db, createUserWithEmailAndPassword, signInWithEmailAndPassword,
  signInAnonymously, signOut, onAuthStateChanged,
  ref, set, get, update, remove, onValue
} from "/firebase.js";

const $ = (q) => document.querySelector(q);
const $$ = (q) => [...document.querySelectorAll(q)];
const params = new URLSearchParams(location.search);
const page = document.body.dataset.page || "home";

const state = {
  playerId: localStorage.getItem("qr_player_id") || crypto.randomUUID(),
  skin: localStorage.getItem("qr_skin") || "skin_001"
};
localStorage.setItem("qr_player_id", state.playerId);

function toast(msg){
  const old = $(".toast"); if(old) old.remove();
  const el = document.createElement("div"); el.className = "toast"; el.textContent = msg;
  document.body.appendChild(el); setTimeout(()=>el.remove(),2600);
}

function setTheme(t){ document.documentElement.dataset.theme=t; localStorage.setItem("qr_theme",t); }
setTheme(localStorage.getItem("qr_theme") || "dark");
window.toggleTheme = () => setTheme(document.documentElement.dataset.theme === "light" ? "dark" : "light");

function nav(){
  if (document.body.dataset.nonnav === "1") return;
  const n=document.createElement("div");
  n.className="nav";
  n.innerHTML=`<a class="logo" href="/">QuizRush <span>AI</span></a><div class="links"><a href="/teacher">Teacher Studio</a><a href="/student">Öğrenci</a><a href="/account">Hesap</a><a href="/mobile">Mobil</a><button class="miniBtn" onclick="toggleTheme()">🌗 Tema</button></div>`;
  document.body.prepend(n);
}
nav();

function getSkin(id){ return SKINS.find(s=>s.id===id) || SKINS[0]; }
function roomRef(code){ return ref(db, `rooms/${code}`); }

onAuthStateChanged(auth, (u)=>{
  const box = $("#authState");
  if(box) box.textContent = u ? `Giriş aktif: ${u.isAnonymous ? "Anonim" : u.email}` : "Giriş yok";
});

async function ensureAnon(){
  if(!auth.currentUser) await signInAnonymously(auth);
  return auth.currentUser;
}

window.anonLogin = async () => {
  try { await ensureAnon(); toast("Anonim giriş aktif"); }
  catch(e){ toast("Anonim giriş hatası: " + e.message); }
};
window.signup = async()=>{ try{ await createUserWithEmailAndPassword(auth,$("#email").value,$("#password").value); toast("Kayıt tamam"); }catch(e){ toast(e.message); } };
window.login = async()=>{ try{ await signInWithEmailAndPassword(auth,$("#email").value,$("#password").value); toast("Giriş tamam"); }catch(e){ toast(e.message); } };
window.logout = async()=>{ await signOut(auth); toast("Çıkış yapıldı"); };

function renderSkins(){
  const box=$("#skins"); if(!box) return;
  box.innerHTML = SKINS.map(s=>`<div class="skin ${state.skin===s.id?"selected":""}" onclick="selectSkin('${s.id}')"><div class="emoji">${s.emoji}</div><b>${s.name}</b><div class="${s.rarity}">${s.rarity}</div><small>${s.price} coin</small></div>`).join("");
}
window.selectSkin=(id)=>{ state.skin=id; localStorage.setItem("qr_skin",id); renderSkins(); toast("Skin seçildi"); };

window.addQuestion = () => {
  const list=$("#manualQuestions"); if(!list) return;
  const i=list.children.length+1;
  const div=document.createElement("div"); div.className="item";
  div.innerHTML=`<b>Soru ${i}</b><input class="q" placeholder="Soru"><input class="a0" placeholder="A"><input class="a1" placeholder="B"><input class="a2" placeholder="C"><input class="a3" placeholder="D"><select class="correct"><option value="0">A doğru</option><option value="1">B doğru</option><option value="2">C doğru</option><option value="3">D doğru</option></select><input class="exp" placeholder="Açıklama">`;
  list.appendChild(div);
};

function collectQuiz(){
  const qs=$$("#manualQuestions .item").map((el,i)=>({
    question:el.querySelector(".q").value || `Soru ${i+1}`,
    answers:[0,1,2,3].map(n=>el.querySelector(`.a${n}`).value || ["A","B","C","D"][n]),
    correct:Number(el.querySelector(".correct").value),
    explanation:el.querySelector(".exp").value || ""
  }));
  return {title:$("#quizTitle")?.value || "QuizRush Quiz", questions:qs};
}

window.generateAI=async()=>{
  const btn=$("#aiBtn"); if(btn){btn.disabled=true;btn.textContent="Üretiliyor...";}
  try{
    const res=await fetch("/api/generate-quiz",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({topic:$("#topic").value,grade:$("#grade").value,count:$("#count").value,difficulty:$("#difficulty").value})});
    const data=await res.json(); if(!data.success) throw new Error(data.error);
    $("#quizTitle").value=data.quiz.title; $("#manualQuestions").innerHTML="";
    data.quiz.questions.forEach(q=>{ addQuestion(); const el=$("#manualQuestions").lastElementChild; el.querySelector(".q").value=q.question; q.answers.forEach((a,i)=>el.querySelector(`.a${i}`).value=a); el.querySelector(".correct").value=q.correct; el.querySelector(".exp").value=q.explanation || ""; });
    toast("AI quiz hazır");
  }catch(e){ toast(e.message); }
  finally{ if(btn){btn.disabled=false;btn.textContent="🤖 AI Üret";} }
};

window.createRoom=async()=>{
  await ensureAnon();
  const quiz=collectQuiz();
  if(!quiz.questions.length) return toast("Önce soru ekle");
  const code=String(Math.floor(100000+Math.random()*900000));
  await set(roomRef(code),{code,hostUid:auth.currentUser.uid,status:"lobby",quiz,current:0,duration:20,questionStartedAt:0,createdAt:Date.now()});
  localStorage.setItem("qr_room",code);
  location.href=`/host?room=${code}`;
};

window.joinRoom=async()=>{
  try{
    await ensureAnon();
    const code=(($("#roomCode")?.value || params.get("room") || "").trim());
    const name=(($("#playerName")?.value || localStorage.getItem("qr_name") || "").trim() || "Oyuncu");
    if(!code) return toast("Oda kodu yaz");
    const snap=await get(roomRef(code));
    if(!snap.exists()) return toast("Oda bulunamadı");
    const s=getSkin(state.skin);
    localStorage.setItem("qr_name",name); localStorage.setItem("qr_room",code);
    await set(ref(db,`rooms/${code}/players/${state.playerId}`),{id:state.playerId,name,skin:state.skin,emoji:s.emoji,score:0,correct:0,answered:false,joinedAt:Date.now()});
    location.href=`/lobby?room=${code}&player=${state.playerId}`;
  }catch(e){ toast("Katılma hatası: " + e.message); }
};

function listenLobby(code){
  onValue(roomRef(code),snap=>{
    const room=snap.val(); if(!room) return;
    if(room.status==="playing") location.href=`/game?room=${code}&player=${params.get("player") || state.playerId}`;
    if(room.status==="results") location.href=`/results?room=${code}`;
    const players=Object.values(room.players || {});
    const pbox=$("#players"); if(pbox) pbox.innerHTML=players.map(p=>`<div class="item"><b>${p.emoji || "👤"} ${p.name}</b><span>${p.score || 0}</span></div>`).join("");
    const c=$("#bigCode"); if(c) c.textContent=code;
    const st=$("#roomStatus"); if(st) st.textContent=`Durum: ${room.status} • Oyuncu: ${players.length}`;
  });
}

window.startGame=async()=>{
  const code=params.get("room") || localStorage.getItem("qr_room");
  const snap=await get(roomRef(code)); const room=snap.val();
  const ups={status:"playing",current:0,questionStartedAt:Date.now()};
  Object.keys(room.players || {}).forEach(pid=>ups[`players/${pid}/answered`]=false);
  await update(roomRef(code),ups);
  location.href=`/game?room=${code}`;
};

window.nextQuestion=async()=>{
  const code=params.get("room") || localStorage.getItem("qr_room");
  const snap=await get(roomRef(code)); const room=snap.val();
  const next=(room.current || 0)+1;
  if(next >= room.quiz.questions.length) return update(roomRef(code),{status:"results"});
  const ups={current:next,questionStartedAt:Date.now()};
  Object.keys(room.players || {}).forEach(pid=>ups[`players/${pid}/answered`]=false);
  await update(roomRef(code),ups);
};
window.showResults=async()=>{ const code=params.get("room") || localStorage.getItem("qr_room"); await update(roomRef(code),{status:"results"}); };
window.kickPlayer=async(pid)=>{ const code=params.get("room") || localStorage.getItem("qr_room"); await remove(ref(db,`rooms/${code}/players/${pid}`)); };
window.resetScores=async()=>{ const code=params.get("room") || localStorage.getItem("qr_room"); const snap=await get(roomRef(code)); const room=snap.val(); const ups={}; Object.keys(room.players||{}).forEach(pid=>{ups[`players/${pid}/score`]=0;ups[`players/${pid}/correct`]=0;}); await update(roomRef(code),ups); };

function listenControl(code){
  onValue(roomRef(code),snap=>{
    const room=snap.val(); if(!room) return;
    const players=Object.values(room.players || {}).sort((a,b)=>(b.score||0)-(a.score||0));
    $("#bigCode") && ($("#bigCode").textContent=code);
    $("#roomStatus") && ($("#roomStatus").textContent=`${room.status} • Soru ${(room.current||0)+1}/${room.quiz?.questions?.length || 0} • Oyuncu ${players.length}`);
    const q=room.quiz?.questions?.[room.current || 0];
    $("#liveQuestion") && ($("#liveQuestion").textContent=q ? q.question : "Soru yok");
    const answered=players.filter(p=>p.answered).length;
    $("#answerStats") && ($("#answerStats").textContent=`Cevaplayan: ${answered}/${players.length}`);
    $("#players") && ($("#players").innerHTML=players.map(p=>`<div class="item space"><span>${p.emoji||"👤"} <b>${p.name}</b> • ${p.score||0} puan • ${p.answered?"✅":"⏳"}</span><button class="miniBtn" onclick="kickPlayer('${p.id}')">Kick</button></div>`).join(""));
  });
}

function listenGame(code,pid){
  let ticking=null;
  onValue(roomRef(code),snap=>{
    const room=snap.val(); if(!room) return;
    if(room.status==="results") return location.href=`/results?room=${code}`;
    const q=room.quiz.questions[room.current];
    $("#qNo") && ($("#qNo").textContent=`Soru ${room.current+1}/${room.quiz.questions.length}`);
    $("#question") && ($("#question").textContent=q.question);
    $("#answers") && ($("#answers").innerHTML=q.answers.map((a,i)=>`<button class="answer" onclick="answer(${i})">${String.fromCharCode(65+i)}) ${a}</button>`).join(""));
    const players=Object.values(room.players||{}).sort((a,b)=>(b.score||0)-(a.score||0));
    $("#leaderboard") && ($("#leaderboard").innerHTML=players.map(p=>`<div class="item"><span>${p.emoji||"👤"} <b>${p.name}</b></span><b>${p.score||0}</b></div>`).join(""));
    const me=room.players?.[pid]; if(me?.answered) $$("#answers .answer").forEach(b=>b.disabled=true);
    clearInterval(ticking);
    ticking=setInterval(()=>{
      const left=Math.max(0,(room.duration||20)-((Date.now()-(room.questionStartedAt||Date.now()))/1000));
      $("#timerBar") && ($("#timerBar").style.width=`${Math.max(0,left/(room.duration||20)*100)}%`);
      if(left<=0) clearInterval(ticking);
    },250);
  });
}
window.answer=async(idx)=>{
  const code=params.get("room") || localStorage.getItem("qr_room");
  const pid=params.get("player") || state.playerId;
  const snap=await get(roomRef(code)); const room=snap.val();
  const p=room.players?.[pid]; if(!p || p.answered) return;
  const q=room.quiz.questions[room.current];
  const left=Math.max(0,(room.duration||20)-((Date.now()-room.questionStartedAt)/1000));
  const correct=idx===q.correct; const gain=correct?500+Math.round(left*25):0;
  await update(ref(db,`rooms/${code}/players/${pid}`),{answered:true,lastAnswer:idx,score:(p.score||0)+gain,correct:(p.correct||0)+(correct?1:0)});
  toast(correct?`Doğru +${gain}`:"Yanlış");
};

function listenResults(code){
  onValue(roomRef(code),snap=>{
    const room=snap.val(); if(!room) return;
    const players=Object.values(room.players||{}).sort((a,b)=>(b.score||0)-(a.score||0));
    const avg=players.length?Math.round(players.reduce((a,p)=>a+(p.score||0),0)/players.length):0;
    $("#stats") && ($("#stats").innerHTML=`<div class="item"><b>Kazanan</b><br>${players[0]?.emoji||"🏆"} ${players[0]?.name||"Yok"}</div><div class="item"><b>Oyuncu</b><br>${players.length}</div><div class="item"><b>Ortalama</b><br>${avg}</div>`);
    $("#resultList") && ($("#resultList").innerHTML=players.map(p=>`<div class="item"><span>${p.emoji||"👤"} <b>${p.name}</b> • ${p.correct||0} doğru</span><b>${p.score||0}</b></div>`).join(""));
  });
}

async function initDebug(){ const h=await fetch("/api/health").then(r=>r.json()).catch(e=>({ok:false,error:e.message})); $("#health") && ($("#health").textContent=JSON.stringify(h,null,2)); }

function init(){
  renderSkins();
  if(page==="teacher"){ addQuestion(); }
  if(page==="host"){ listenControl(params.get("room") || localStorage.getItem("qr_room")); }
  if(page==="lobby"){ listenLobby(params.get("room") || localStorage.getItem("qr_room")); }
  if(page==="game"){ listenGame(params.get("room") || localStorage.getItem("qr_room"), params.get("player") || state.playerId); }
  if(page==="results"){ listenResults(params.get("room") || localStorage.getItem("qr_room")); }
  if(page==="debug"){ initDebug(); }
}
init();
