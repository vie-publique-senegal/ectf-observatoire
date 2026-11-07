
// Vues du portail public, reprises à l'identique du POC V1 (poc-ectf, js1.js) : mêmes gabarits HTML,
// mêmes classes, mêmes textes. Seules changent la source des données (D, construit par
// /api/public/portail à partir des données publiées) et la navigation (routes Nuxt).
// H : { aller(vue), rendre(), envoyer(chemin, corps) } fourni par le composable usePortail().
export function creerPortail(D, H){
const $=s=>document.querySelector(s);
let app=null;
const YEARS=D.meta.annees;
const YEARS_GOV=D.meta.anneesGouv&&D.meta.anneesGouv.length?D.meta.anneesGouv:YEARS;
const T=D.T, TI={}; T.forEach(t=>TI[t.id]=t);
const O=D.O;

/* ------------------------------------------------------------- format */
const nb=v=>v==null?'':Math.round(v).toLocaleString('fr-FR');
const fcfa=v=>v==null?'':nb(v)+' FCFA';
const pct=v=>v==null?'':v.toLocaleString('fr-FR',{maximumFractionDigits:1})+' %';
const mf=v=>{ if(v==null) return ''; const a=Math.abs(v); if(a>=1e9) return (v/1e9).toLocaleString('fr-FR',{maximumFractionDigits:2})+' Md'; if(a>=1e6) return (v/1e6).toLocaleString('fr-FR',{maximumFractionDigits:1})+' M'; return nb(v); };
const esc=s=>String(s??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const norm=s=>String(s).normalize('NFD').replace(/[̀-ͯ]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
const TYPE={commune:'Commune',ville:'Ville',cd:'Conseil départemental'};

/* ------------------------------------------------------------- icônes (trait 1,8 px) */
const I={
 search:'<circle cx="11" cy="11" r="7"/><path d="M20 20l-4.2-4.2"/>',
 check:'<path d="M5 12.5l4.5 4.5L19 7.5"/>',
 alert:'<path d="M12 4l9 16H3z"/><path d="M12 10v4M12 17.5v.5"/>',
 minus:'<circle cx="12" cy="12" r="8.5"/><path d="M8 12h8"/>',
 info:'<circle cx="12" cy="12" r="8.5"/><path d="M12 11v5M12 8v.5"/>',
 dl:'<path d="M12 4v11M7 10.5l5 5 5-5M5 19.5h14"/>',
 compare:'<path d="M5 20V10M12 20V4M19 20v-7"/>',
 flag:'<path d="M5 21V4M5 4h11l-2 4 2 4H5"/>',
 map:'<path d="M9 4L3 6.5v13.5l6-2.5 6 2.5 6-2.5V4l-6 2.5z"/><path d="M9 4v13.5M15 6.5V20"/>',
 doc:'<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4M9 12h6M9 16h6"/>',
 user:'<circle cx="12" cy="8.5" r="3.8"/><path d="M4.5 20.5c1-4 4-6.2 7.5-6.2s6.5 2.2 7.5 6.2"/>',
 up:'<path d="M12 19V5M6 11l6-6 6 6"/>',
 copy:'<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 00-1-1H5a1 1 0 00-1 1v10a1 1 0 001 1h3"/>',
 lock:'<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 018 0v3"/>',
 arrow:'<path d="M5 12h14M13 6l6 6-6 6"/>',
 expand:'<path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5"/>',
 shrink:'<path d="M9 4v5H4M20 9h-5V4M15 20v-5h5M4 15h5v5"/>',
 play:'<path d="M8 5.5v13l10.5-6.5z"/>',
 pause:'<path d="M9 5.5v13M15 5.5v13"/>',
};
const ic=(n,c='ic')=>`<svg class="${c}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${I[n]}</svg>`;

/* ------------------------------------------------------------- statuts */
const ST={validee:['Validée','check'],controlee:['Contrôlée','check'],a_verifier:['À vérifier','alert'],absente:['Donnée absente','minus'],non_calculable:['Non calculable','minus'],non_collectee:['Non collectée','minus'],corrigee:['Corrigée','info']};
const badge=(s,label)=>`<span class="badge b-${s}">${ic(ST[s][1])}${label||ST[s][0]}</span>`;

/* ------------------------------------------------------------- indicateurs */
const IND={
 'IND-01':{n:'Population de référence',u:'hab.',f:nb,def:'Effectif de population, année et méthode (ANSD). 2023 : projection, 2013 : RGPHAE.'},
 'IND-02':{n:'Recettes réalisées',u:'FCFA',f:fcfa,def:'Somme des recettes recouvrées de fonctionnement et d’investissement, hors reports à nouveau (chap. 12).',map:1},
 'IND-03':{n:'Ressources propres',u:'FCFA',f:fcfa,def:'Recettes réalisées des chapitres 70 à 74 (exploitation, domaine, impôts locaux, taxes, produits divers).',map:1},
 'IND-04':{n:'Transferts reçus',u:'FCFA',f:fcfa,def:'Dotations effectivement reçues : chap. 75 (fonctionnement, FDD) et chap. 10 (investissement, FECT et fonds de concours).',map:1},
 'IND-05':{n:'Part des transferts',u:'%',f:pct,def:'Transferts reçus / recettes réalisées × 100. Recalculé à partir des montants.',map:1,ratio:1},
 'IND-06':{n:'Réalisation des recettes',u:'%',f:pct,def:'Recettes réalisées / prévisions de recettes × 100, même exercice, hors reports.',map:1,ratio:1},
 'IND-07':{n:'Exécution des dépenses',u:'%',f:pct,def:'Dépenses exécutées / crédits prévus × 100. Le stade (engagement, liquidation, mandatement) n’est pas précisé dans les fichiers sources.',map:1,ratio:1},
 'IND-08':{n:'Investissement par habitant',u:'FCFA/hab.',f:v=>v==null?'':nb(v)+' FCFA',def:'Dépenses d’investissement exécutées / population 2023 (ANSD).',map:1,ratio:1},
 'IND-09':{n:'Publication du budget',u:'oui/non',def:'Budget publié (oui, non vérifié, indisponible) avec preuve et date. Collecte à organiser auprès des 20 communes pilotes.',nc:1},
 'IND-10':{n:'Publication des comptes',u:'oui/non',def:'Nature de la pièce publiée (compte administratif, compte de gestion) et date. Collecte à organiser.',nc:1},
 'IND-11':{n:'Participation documentée',u:'nombre',f:v=>v==null?'':nb(v)+' sessions',def:'Nombre de concertations avec compte rendu. En attendant les comptes rendus, la fiche montre les sessions du conseil déclarées.'},
 'IND-12':{n:'Équipements de proximité',u:'nombre',def:'Écoles élémentaires, établissements moyen-secondaire et postes de santé fonctionnels (IND-18 + IND-19 + IND-20).',nc:1,map:1,sv:1,f:v=>v==null?'':nb(v)},
 // Ratios de structure budgétaire (étude de faisabilité ONDDL 2014, annexe 7) : hors couverture du premier lot
 'IND-13':{n:'Taux d’équipement',u:'%',f:pct,def:'Dépenses d’investissement exécutées / recettes réelles de fonctionnement (hors reports) × 100.',map:1,ratio:1,st:1},
 'IND-14':{n:'Part de l’investissement',u:'%',f:pct,def:'Dépenses d’investissement exécutées / dépenses exécutées × 100.',map:1,ratio:1,st:1},
 'IND-15':{n:'Part du fonctionnement',u:'%',f:pct,def:'Dépenses de fonctionnement exécutées / dépenses exécutées × 100 (complément de IND-14).',map:1,ratio:1,st:1},
 'IND-16':{n:'Part du FDD dans les recettes',u:'%',f:pct,def:'FDD reçu (chap. 75) / recettes réalisées hors reports × 100.',map:1,ratio:1,st:1},
 // Équipements scolaires et sanitaires (inventaires ARD) : dernière valeur connue, hors couverture du premier lot
 'IND-18':{n:'Écoles élémentaires publiques',u:'écoles',f:v=>v==null?'':nb(v),def:'Nombre d’écoles élémentaires publiques à la date de l’inventaire de l’ARD.',map:1,sv:1},
 'IND-19':{n:'Établissements moyen-secondaire',u:'établissements',f:v=>v==null?'':nb(v),def:'Collèges (CEM) et lycées publics.',map:1,sv:1},
 'IND-20':{n:'Postes de santé fonctionnels',u:'postes',f:v=>v==null?'':nb(v),def:'Postes de santé publics fonctionnels ; centres de santé et hôpitaux en note.',map:1,sv:1},
 'IND-21':{n:'Habitants par poste de santé',u:'hab./poste',f:v=>v==null?'':nb(v)+' hab.',def:'Population RGPH-5 2023 / postes de santé fonctionnels.',map:1,ratio:1,sv:1},
 'IND-17':{n:'Part des ressources propres dans les recettes',u:'%',f:pct,def:'Ressources propres (chap. 70 à 74) / recettes réalisées hors reports × 100.',map:1,ratio:1,st:1},
};
const ALL=Object.keys(IND);
const ORDER=ALL.filter(c=>!IND[c].st&&!(IND[c].sv&&c!=='IND-12'));       // premier lot : base de la couverture « x/12 »
const STRUCT=ALL.filter(c=>IND[c].st);
const hasAny=c=>Object.values(D.O).some(o=>o[c]&&Object.values(o[c]).some(x=>x.v!=null));
ALL.forEach(c=>{ const r=D.ind&&D.ind[c]; if(!r) return; if(r.n) IND[c].n=r.n; if(r.def) IND[c].def=r.def; IND[c].fiche=r;
  if(IND[c].nc&&hasAny(c)){ delete IND[c].nc; const cat=r.cat||[]; IND[c].f=r.vt==='category'?(v=>{const m=cat.find(x=>x.value===v);return m?m.label:String(v??'');}):(v=>v==null?'':nb(v)); } });
const SRC=i=>D.SRC[i]??'';
const NOTE=i=>i==null?'':D.NOTE[i];
const obs=(tid,ind,y)=>O[tid]?.[ind]?.[String(y)];
function latest(tid,ind){const ys=O[tid]?.[ind]; if(!ys) return null; const k=Object.keys(ys).filter(y=>ys[y].v!=null).sort().pop(); return k?{y:+k,...ys[k]}:null;}
function latestOk(tid,ind){const ys=O[tid]?.[ind]; if(!ys) return null; const k=Object.keys(ys).filter(y=>ys[y].v!=null&&ys[y].s!=='a_verifier').sort().pop(); return k?{y:+k,...ys[k]}:null;}
function hasData(tid){const o=O[tid]; if(!o) return false; return ['IND-02','GOV-PERS'].some(i=>o[i]&&Object.values(o[i]).some(x=>x.v!=null));}
function coverage(tid){let n=0; ORDER.forEach(i=>{ if(latest(tid,i)) n++; }); return n;}

/* ------------------------------------------------------------- état (session) */
// Exercice de référence : le plus récent dont la couverture atteint au moins la moitié de celle
// de l'exercice le mieux couvert (un exercice en cours, à peine renseigné, n'est pas retenu)
const YREF=(()=>{ const n={}; Object.values(O).forEach(o=>{ const s=o['IND-02']; if(s) Object.keys(s).forEach(k=>{ if(s[k].v!=null) n[k]=(n[k]||0)+1; }); });
  const max=Math.max(0,...Object.values(n)); const ok=Object.keys(n).filter(k=>n[k]>=max/2).map(Number); return ok.length?Math.max(...ok):YEARS[YEARS.length-1]; })();
const S={mode:'pub',view:'home',tid:null,tab:'synthese',cmp:[],cmpInd:'IND-06',cmpYear:YREF,mapInd:'IND-06',mapYear:YREF,mapLevel:'dep',mapSel:null,mapFull:false,mapCom:null,mapPlay:false,
  terrQ:'',terrReg:'Toutes',terrType:'commune',terrData:'tous',docQ:'',docTh:'Tous',annQ:'',annReg:'Toutes',annTri:'commune',annMax:60,
  annProps:[],indTh:'Tous',impr:false};
const PILOTES=T.filter(t=>t.pi);
if(PILOTES.length) S.terrReg=PILOTES[0].r;

/* ------------------------------------------------------------- utilitaires UI */
function toast(m){const t=$('#toast'); t.textContent=m; t.hidden=false; clearTimeout(toast.h); toast.h=setTimeout(()=>t.hidden=true,3200);}
function dialog(title,html,after){$('#dlg-t').textContent=title; $('#dlg-b').innerHTML=html; const d=$('#dlg'); if(!d.open) d.showModal(); after&&after($('#dlg-b'));}
function copyText(txt,ta){ const done=()=>toast('Copié dans le presse-papiers'); try{ navigator.clipboard.writeText(txt).then(done,()=>{ta&&ta.select();toast('Sélection prête : copiez avec Ctrl+C');}); }catch(e){ ta&&ta.select(); toast('Sélection prête : copiez avec Ctrl+C'); } }
function csvDialog(title,rows,cite){
  const txt=rows.map(r=>r.map(c=>{c=c==null?'':String(c); return /[;"\n]/.test(c)?'"'+c.replace(/"/g,'""')+'"':c;}).join(';')).join('\n');
  dialog(title,`<p class="small">Export UTF-8, séparateur point-virgule. Citation : <i>${esc(cite)}</i></p><textarea class="csv" id="csv-ta" readonly>${esc(txt)}</textarea><div class="row"><button class="btn pri" type="button" id="csv-c">${ic('copy')}Copier le CSV</button><span class="cap">${rows.length-1} lignes</span></div>`,b=>{ b.querySelector('#csv-c').onclick=()=>copyText(txt,b.querySelector('#csv-ta')); });
}
function go(view,extra={}){Object.assign(S,{view},extra); H.aller(view); }
function render(){ H.rendre(); }

/* ------------------------------------------------------------- recherche (F01) */
const ALIAS={'ziguichor':'ziguinchor','sehiou':'sedhiou','sedhiou':'sedhiou'};
const IDX=T.map(t=>({t,k:norm(t.n+' '+(t.t==='cd'?t.d:''))}));
function search(q){ q=norm(q); if(q.length<2) return []; q=q.split(' ').map(w=>ALIAS[w]||w).join(' ');
  const res=[]; for(const x of IDX){ const p=x.k.indexOf(q); if(p>=0) res.push([p===0?0:(x.k.includes(' '+q)?1:2),x.t]); }
  res.sort((a,b)=>a[0]-b[0]||(b[1].p||0)-(a[1].p||0)); return res.slice(0,8).map(r=>r[1]); }
function searchBox(id,big){
  return `<div class="search" role="combobox" aria-expanded="false" aria-haspopup="listbox">${ic('search','')}<label class="sr" for="${id}">Rechercher une collectivité</label><input id="${id}" type="search" autocomplete="off" placeholder="Nom d'une commune, d'un département… (ex. Sedhiou, Ziguichor)" ${big?'':'style="min-height:46px;padding-block:10px;font-size:16px"'}><div class="sugg" role="listbox" hidden></div></div>`;
}
function bindSearch(root,id){
  const inp=root.querySelector('#'+id), box=inp.parentElement.querySelector('.sugg'); let cur=-1,list=[];
  const draw=()=>{ list=search(inp.value); box.hidden=!list.length&&inp.value.length<2; if(!list.length){ box.innerHTML=inp.value.length>=2?`<div style="padding:14px 16px" class="small muted">Aucune collectivité ne correspond. Vérifiez l'orthographe.</div>`:''; box.hidden=inp.value.length<2; return;}
    box.innerHTML=list.map((t,i)=>`<button type="button" role="option" data-id="${t.id}" class="${i===cur?'on':''}"><span><b>${esc(t.n)}</b> <span class="small muted">· ${TYPE[t.t]} · Dépt. ${esc(t.d)} · Rég. ${esc(t.r)}</span></span>${hasData(t.id)?'<span class="badge b-controlee">Données</span>':'<span class="badge b-absente">Pas encore de données</span>'}</button>`).join('');
    box.querySelectorAll('button').forEach(b=>b.onclick=()=>openFiche(b.dataset.id)); };
  inp.addEventListener('input',()=>{cur=-1;draw();});
  inp.addEventListener('keydown',e=>{ if(e.key==='ArrowDown'){cur=Math.min(cur+1,list.length-1);draw();e.preventDefault();} if(e.key==='ArrowUp'){cur=Math.max(cur-1,0);draw();e.preventDefault();} if(e.key==='Enter'&&list.length){openFiche(list[Math.max(cur,0)].id);} if(e.key==='Escape'){box.hidden=true;} });
  inp.addEventListener('blur',()=>setTimeout(()=>box.hidden=true,200));
}
function openFiche(id,tab='synthese'){ go('fiche',{tid:id,tab}); }

/* ------------------------------------------------------------- agrégations (carte, régions) */
const COMM=T.filter(t=>t.t==='commune');
function aggregate(ids,ind,y){
  if(IND[ind]?.sv){ // inventaires : dernière valeur connue de chaque commune, quel que soit l'exercice
    let n=0,s=0,pop=0,po=0; ids.forEach(id=>{ if(ind==='IND-21'){ const P=latest(id,'IND-20'); if(P&&P.v!=null&&TI[id].p){ n++; po+=P.v; pop+=TI[id].p; } return; }
      const L=latest(id,ind); if(L&&L.v!=null){ n++; s+=L.v; } });
    return {v:n?(ind==='IND-21'?(po?pop/po:null):s):null,n,N:ids.length,a:{}}; }
  // somme des montants des communes renseignées, ratios recalculés (RG-04.2)
  let a={rec_e:0,rec_p:0,prop_e:0,tr_e:0,dep_e:0,dep_p:0,di_e:0,df_e:0,rf_e:0,fdd:0,pop:0},n=0,N=ids.length,pop=0;
  ids.forEach(id=>{ const o=obs(id,'IND-02',y); if(!o||o.v==null||!o.d) return; if(o.s==='a_verifier') return; n++; for(const k in a) if(o.d[k]!=null) a[k]+=o.d[k]; if(TI[id].p) a.pop+=TI[id].p; });
  let v=null;
  if(n){ switch(ind){
    case 'IND-02':v=a.rec_e;break; case 'IND-03':v=a.prop_e;break; case 'IND-04':v=a.tr_e;break;
    case 'IND-05':v=a.rec_e?100*a.tr_e/a.rec_e:null;break; case 'IND-06':v=a.rec_p?100*a.rec_e/a.rec_p:null;break;
    case 'IND-07':v=a.dep_p?100*a.dep_e/a.dep_p:null;break; case 'IND-08':v=a.pop?a.di_e/a.pop:null;break;
    case 'IND-13':v=a.rf_e?100*a.di_e/a.rf_e:null;break; case 'IND-14':v=a.dep_e?100*a.di_e/a.dep_e:null;break;
    case 'IND-15':v=a.dep_e?100*a.df_e/a.dep_e:null;break; case 'IND-16':v=a.rec_e?100*a.fdd/a.rec_e:null;break;
    case 'IND-17':v=a.rec_e?100*a.prop_e/a.rec_e:null;break; } }
  return {v,n,N,a};
}
const depCommunes={}; COMM.forEach(t=>{(depCommunes[t.r+'|'+t.d]??=[]).push(t.id);});
const regCommunes={}; COMM.forEach(t=>{(regCommunes[t.r]??=[]).push(t.id);});
const REGIONS=[...new Set(T.map(t=>t.r))].filter(Boolean).sort((a,b)=>a.localeCompare(b,'fr'));
// Pôles territoriaux actifs (server/assets/poles.json) : agrégation des communes de leurs régions
const POLES=(D.poles||[]).map(p=>({...p,regs:REGIONS.filter(r=>p.regions.some(x=>norm(x)===norm(r)))})).filter(p=>p.regs.length);
const poleCommunes=Object.fromEntries(POLES.map(p=>[p.nom,p.regs.flatMap(r=>regCommunes[r]||[])]));
const poleDe=r=>POLES.find(p=>p.regs.includes(r));
const regAvec=k=>REGIONS.filter(r=>T.some(t=>t.r===r&&O[t.id]?.[k]&&Object.values(O[t.id][k]).some(x=>x.v!=null)));
const FIN_REGS=regAvec('IND-02'), GOV_REGS=[...new Set([...regAvec('GOV-PERS'),...regAvec('GOV-ELUS'),...regAvec('IND-11')])];
const nRegTxt=n=>n>1?`${n} régions`:`${n} région`;

/* ------------------------------------------------------------- graphiques */
function colChart(rows,{h=230,keys}={}){
  // rows: [{label, a (prévu), b (exécuté), sa, sb}]
  const W=640,P={l:56,r:8,t:18,b:30}; const max=Math.max(1,...rows.flatMap(r=>[r.a||0,r.b||0]));
  const step=niceStep(max); const top=Math.ceil(max/step)*step; const iw=W-P.l-P.r, ih=h-P.t-P.b; const gw=iw/rows.length; const bw=Math.min(28,gw/2.8);
  const y=v=>P.t+ih-(v/top)*ih; let g='';
  for(let v=0;v<=top+1;v+=step) g+=`<g class="grid"><line x1="${P.l}" x2="${W-P.r}" y1="${y(v)}" y2="${y(v)}"/></g><text x="${P.l-8}" y="${y(v)+4}" text-anchor="end">${mf(v)}</text>`;
  rows.forEach((r,i)=>{ const cx=P.l+gw*i+gw/2;
    if(r.a!=null) g+=`<rect x="${cx-bw-2}" y="${y(r.a)}" width="${bw}" height="${Math.max(0,y(0)-y(r.a))}" rx="3" fill="var(--data-planned)"><title>Prévu ${r.label} : ${fcfa(r.a)}</title></rect>`;
    if(r.b!=null) g+=`<rect x="${cx+2}" y="${y(r.b)}" width="${bw}" height="${Math.max(0,y(0)-y(r.b))}" rx="3" fill="${r.warn?'var(--warning)':'var(--teal)'}"><title>Exécuté ${r.label} : ${fcfa(r.b)}</title></rect>`;
    if(r.a==null&&r.b==null) g+=`<text x="${cx}" y="${y(0)-8}" text-anchor="middle">absente</text>`;
    g+=`<text x="${cx}" y="${h-8}" text-anchor="middle">${r.label}</text>`; });
  return `<div class="chart"><svg viewBox="0 0 ${W} ${h}" role="img" aria-label="Graphique prévu et exécuté par année">${g}</svg></div><div class="keys"><span><i style="background:var(--data-planned)"></i>${keys?.[0]||'Prévu'}</span><span><i style="background:var(--teal)"></i>${keys?.[1]||'Exécuté'}</span><span><i style="background:var(--warning)"></i>Exécuté, à vérifier</span></div>`;
}
function niceStep(max){ const raw=max/4; const p=Math.pow(10,Math.floor(Math.log10(raw))); const n=raw/p; return (n<=1?1:n<=2?2:n<=2.5?2.5:n<=5?5:10)*p; }
function lineChart(series,{h=200,unit='%',max}={}){
  const W=640,P={l:44,r:12,t:16,b:28}; const all=series.flatMap(s=>s.pts.map(p=>p[1]).filter(v=>v!=null)); const mx=max??Math.max(10,...all);
  const step=niceStep(mx), top=Math.ceil(mx/step)*step, iw=W-P.l-P.r, ih=h-P.t-P.b;
  const x=i=>P.l+iw*(YEARS.length>1?i/(YEARS.length-1):.5), y=v=>P.t+ih-(v/top)*ih; let g='';
  for(let v=0;v<=top+1e-9;v+=step) g+=`<g class="grid"><line x1="${P.l}" x2="${W-P.r}" y1="${y(v)}" y2="${y(v)}"/></g><text x="${P.l-8}" y="${y(v)+4}" text-anchor="end">${Math.round(v)}${unit==='%'?' %':''}</text>`;
  YEARS.forEach((yr,i)=>g+=`<text x="${x(i)}" y="${h-6}" text-anchor="middle">${yr}</text>`);
  series.forEach(s=>{ let d='',pen=false; s.pts.forEach((p,i)=>{ if(p[1]==null){pen=false;return;} d+=(pen?'L':'M')+x(i)+','+y(p[1]); pen=true; });
    g+=`<path d="${d}" fill="none" stroke="${s.c}" stroke-width="2.5"/>`;
    s.pts.forEach((p,i)=>{ if(p[1]!=null) g+=`<circle cx="${x(i)}" cy="${y(p[1])}" r="4" fill="${p[2]==='a_verifier'?'var(--warning)':s.c}" stroke="var(--surface-000)" stroke-width="1.5"><title>${s.n} ${YEARS[i]} : ${pct(p[1])}</title></circle>`; }); });
  return `<div class="chart"><svg viewBox="0 0 ${W} ${h}" role="img" aria-label="Évolution des ratios">${g}</svg></div><div class="keys">${series.map(s=>`<span><i style="background:${s.c}"></i>${s.n}</span>`).join('')}<span><i style="background:var(--warning)"></i>Point à vérifier</span></div>`;
}

/* ------------------------------------------------------------- carte */
function mapSVG({ind,year,level,selDep,small,highlight}){
  const W=1000,H=D.mapH; let vals={};
  if(level==='dep') D.geoDep.forEach(g=>{ if(!g.dep) return; const ids=depCommunes[g.reg+'|'+g.dep]||[]; vals[g.nom]=aggregate(ids,ind,year); });
  else if(level==='pole') D.geoReg.forEach(g=>{ const reg=REGIONS.find(r=>norm(r)===norm(g.nom)); const p=reg&&poleDe(reg); vals[g.nom]=p?{...aggregate(poleCommunes[p.nom],ind,year),pole:p.nom}:null; });
  else D.geoReg.forEach(g=>{ const reg=Object.keys(regCommunes).find(r=>norm(r)===norm(g.nom)); vals[g.nom]=aggregate(regCommunes[reg]||[],ind,year); });
  const vs=Object.values(vals).filter(x=>x&&x.v!=null).map(x=>x.v); const arr=(level==='pole'?[...new Set(vs)]:vs).sort((a,b)=>a-b);
  const br=arr.length?[.2,.4,.6,.8].map(q=>arr[Math.min(arr.length-1,Math.floor(q*arr.length))]):[];
  const cls=v=>{ let i=0; while(i<br.length&&v>br[i]) i++; return i+1; };
  const geo=level==='dep'?D.geoDep:D.geoReg;
  let paths=geo.map(g=>{ const x=vals[g.nom]; const on=(small&&highlight&&g.dep===highlight)||(selDep===g.nom);
    const fill=small?(g.dep===highlight?'var(--brand)':'var(--surface-200)'):(x&&x.v!=null?`var(--seq-${cls(x.v)})`:'url(#hatch)');
    const nom=level==='dep'?'Département de '+g.nom:level==='pole'&&x&&x.pole?'Région de '+g.nom+' · pôle '+x.pole:'Région de '+g.nom;
    const val=small?'':(x&&x.v!=null?IND[ind].f(x.v)+(IND[ind].sv?' · dernier inventaire':' · '+year):'Donnée absente');
    return `<path class="dep${on?' on':''}" data-k="${esc(g.nom)}" data-nom="${esc(nom)}" data-val="${esc(val)}" d="${g.p}" fill="${fill}"><title>${esc(nom)}${val?' : '+esc(val):''}</title></path>`; }).join('');
  if(level==='dep') paths+=D.geoReg.map(g=>`<path class="reg" d="${g.p}"/>`).join('');
  const svg=`<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Carte du Sénégal par ${level==='dep'?'département':'région'}"><defs><pattern id="hatch" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="8" height="8" fill="var(--surface-200)"/><line x1="0" y1="0" x2="0" y2="8" stroke="var(--no-data)" stroke-width="3"/></pattern></defs>${paths}</svg>`;
  return {svg,vals,br,cls};
}

/* ============================================================= VUES PUBLIQUES */
const NAV_PUB=[['home','Accueil'],['territoires','Territoires'],['carte','Carte'],['finances','Finances'],['comparer','Comparer'],['annuaire','Annuaire des maires'],['documents','Documents']];
const NAV_BO=[['tableau','Tableau de bord'],['imports','Imports'],['circuit','Validation'],['controles','Alertes'],['signalements','Signalements'],['journal','Journal']];

/* Illustrations « À la une » : pictogrammes au trait, une métaphore par rapport thématique
   (couleurs de la charte via les classes .il-*). 1 profil démographique : baobab et habitants ;
   2 finances : épis de mil (réalisé) sous la ligne du prévu ; 3 compétences : de l'État aux
   collectivités ; 4 services sociaux de base : case, puits, pousse. */
const ILL={
1:`<path class="il-ink" d="M18 122H222"/><path class="il-ink" d="M108 122c3-20-2-34-4-48M132 122c-3-20 2-34 4-48M104 74c4 4 28 4 32 0"/><path class="il-acc" d="M104 74c-8-8-16-12-26-17M105 72c-1-12-4-21-8-29M120 71V38M135 72c2-12 5-21 9-29M136 74c9-8 17-12 27-16"/><g class="il-ocre-f"><circle cx="77" cy="56" r="3.5"/><circle cx="96" cy="41" r="3.5"/><circle cx="120" cy="35" r="3.5"/><circle cx="145" cy="41" r="3.5"/><circle cx="164" cy="57" r="3.5"/></g><circle class="il-ocre" cx="192" cy="38" r="11"/><g class="il-terre-f"><circle cx="38" cy="114" r="2.6"/><circle cx="50" cy="114" r="2.6"/><circle cx="62" cy="114" r="2.6"/><circle cx="74" cy="114" r="2.6"/><circle cx="166" cy="114" r="2.6"/><circle cx="178" cy="114" r="2.6"/><circle cx="190" cy="114" r="2.6"/><circle cx="202" cy="114" r="2.6"/></g>`,
2:`<path class="il-ink" d="M18 122H222"/><path class="il-mut" stroke-dasharray="4 6" d="M50 36H190"/><path class="il-acc" d="M80 122V92M120 122V72M160 122V52M80 108c-8-2-12-7-14-13M120 100c8-2 12-8 14-14M160 92c-8-2-12-8-14-14M160 76c8-2 12-7 14-13"/><g class="il-ocre"><ellipse cx="80" cy="82" rx="4.5" ry="11"/><ellipse cx="120" cy="62" rx="4.5" ry="11"/><ellipse cx="160" cy="42" rx="4.5" ry="11"/></g><g class="il-ocre-f"><circle cx="80" cy="68" r="1.8"/><circle cx="120" cy="48" r="1.8"/></g>`,
3:`<path class="il-ink" d="M18 122H222M32 122V82a26 26 0 0 1 52 0v40M134 122v-16a11 11 0 0 1 22 0v16M166 122v-16a11 11 0 0 1 22 0v16M198 122v-16a11 11 0 0 1 22 0v16"/><path class="il-acc" stroke-width="2.6" stroke-dasharray="0.5 8" d="M64 62C96 22 160 28 177 92"/><g class="il-ocre-f"><circle cx="58" cy="96" r="4"/><circle cx="145" cy="112" r="3.2"/><circle cx="177" cy="112" r="3.2"/><circle cx="209" cy="112" r="3.2"/></g><path class="il-ocre" d="M171 86l6 7 6-7"/>`,
4:`<path class="il-ink" d="M18 122H222M40 122V98h48v24M58 122v-14h12v14"/><path class="il-terre" d="M33 98l31-26 31 26"/><path class="il-ink" d="M130 122V104M166 122V104M130 104h36M128 104V70M168 104V70M124 70h48"/><path class="il-mut" d="M148 70v16"/><path class="il-acc" d="M141 86h14l-2 9h-10z"/><path class="il-acc" d="M200 122V98M200 106c-9 0-14-5-15-12 8 0 14 4 15 12M200 100c8 0 13-6 14-13-8 0-13 5-14 13"/><path class="il-acc-f" d="M148 112c-3 4-3 7 0 7s3-3 0-7z"/>`
};
const illus=n=>`<svg viewBox="0 0 240 140" fill="none" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${ILL[n]||ILL[2]}</svg>`;
function vHome(){
  // Accueil « portail de service public » (direction A, maquette du 7 nov. 2026) : recherche,
  // À la une (rapports thématiques), dernières mises à jour + chiffres clés, champs d'action,
  // ressources documentaires, contact. Toutes les valeurs viennent du jeu de données publié.
  const nCom=COMM.length, popT=COMM.reduce((s,t)=>s+(t.p||0),0);
  const nDep=T.filter(t=>t.t==='cd').length, nVil=T.filter(t=>t.t==='ville').length;
  const withFin=T.filter(t=>obs(t.id,'IND-02',YREF)?.v!=null).length;
  const regAgg=aggregate(Object.values(regCommunes).flat(),'IND-06',YREF);
  const finAnnees=YEARS.length?`${YEARS[0]}–${YEARS[YEARS.length-1]}`:'';
  const govAnnees=YEARS_GOV.length?`${YEARS_GOV[0]}–${YEARS_GOV[YEARS_GOV.length-1]}`:'';
  const nGov=Object.values(O).filter(o=>o['GOV-PERS']||o['GOV-ELUS']).length;
  const genere=new Date(D.meta.genere).toLocaleDateString('fr-FR');
  const pubs=pubsOnddl(), them=pubs.filter(d=>/th[ée]matique/i.test(d.t));
  const une=(them.length?them:pubs).slice(0,4);
  const lien=(d,txt)=>d.url?`<a href="${esc(d.url)}" target="_blank" rel="noopener">${txt}</a>`:`<a href="#" data-go="publications">${txt}</a>`;
  const docs=D.docs.filter(d=>d.url&&d.ty!=='Synthèse régionale').sort((a,b)=>(b.y||0)-(a.y||0)).slice(0,5);
  const majs=[
    ['Finances locales',`${finAnnees} · ${nRegTxt(FIN_REGS.length)} publiée${FIN_REGS.length>1?'s':''}, ${nb(T.filter(t=>O[t.id]?.['IND-02']).length)} collectivités`,'finances',badge('validee','Validée')],
    ['Gouvernance',`${govAnnees} · personnel, conseil, état civil : ${nb(nGov)} collectivités`,'territoires',badge('validee','Validée')],
    ['Population',`Référence ANSD, ${nb(COMM.filter(t=>t.p).length)} communes rapprochées du référentiel`,'territoires',''],
    ...(them.length?[['Publications',`${them.length} rapports thématiques de l’Observatoire`,'publications','']]:[]),
    ['Catalogue',`${D.docs.length} document${D.docs.length>1?'s':''} et ${D.datasets.length} jeu${D.datasets.length>1?'x':''} de données`,'documents','']
  ];
  const champ=(icone,titre,texte,liens)=>`<div class="acc-champ">${ic(icone,'acc-champ-ic')}<h3>${titre}</h3><p class="muted">${texte}</p><ul>${liens.map(([v,l])=>`<li><a href="#" data-go="${v}">${l}</a></li>`).join('')}</ul></div>`;
  return `<div class="acc">
  <section class="acc-hero acc-band"><div class="acc-hero-in">
    <div class="stack">
      <h1>Ressources et données publiques sur les collectivités territoriales du Sénégal</h1>
      <p class="lead muted">Budgets, conseils, compétences transférées : chaque chiffre est daté, sourcé et vérifié par l’Observatoire avant publication.</p>
    </div>
    <div class="stack">
      <p class="acc-lbl">Rechercher une collectivité</p>
      ${searchBox('q-home',true)}
      <div class="row small acc-raccourcis"><span class="muted">Accès fréquents :</span>
        <a href="#" data-go="finances">Finances ${YREF}</a><a href="#" data-go="carte">Carte</a><a href="#" data-go="comparer">Comparer</a><a href="#" data-go="annuaire">Annuaire des maires</a>
      </div>
    </div>
  </div></section>

  ${une.length?`<section class="acc-sec">
    <div class="acc-titre"><h2>À la une</h2><a href="#" data-go="publications">Toutes les publications</a></div>
    <div class="acc-une">${une.map((d,i)=>{ const m=d.t.match(/th[ée]matique\s*(\d+)/i);
      return `<article class="acc-une-it c${i%4+1}"><div class="acc-une-cov" aria-hidden="true">${illus(m?+m[1]:0)}<span class="acc-une-num">${m?'n° '+m[1]:esc(String(d.y||'ONDDL'))}</span></div>
        <p class="acc-sur">${esc(d.ty)}${d.th?' · '+esc(d.th):''}</p>
        <h3>${lien(d,esc(d.t.replace(/^Rapport th[ée]matique\s*\d+\s*[–-]\s*/i,'')))}</h3></article>`; }).join('')}</div>
  </section>`:''}

  <section class="acc-sec acc-duo">
    <div class="acc-maj">
      <div class="acc-titre"><h2>Dernières mises à jour</h2></div>
      <ul class="acc-liste">${majs.map(([c,t,v,b])=>`<li><span class="acc-cat">${c}</span><a href="#" data-go="${v}">${t}</a>${b}</li>`).join('')}</ul>
      <p class="cap">Version des données ${esc(D.meta.version)} · générée le ${genere}</p>
    </div>
    <aside class="acc-cles" aria-labelledby="acc-cles-t">
      <h2 id="acc-cles-t">Chiffres clés</h2>
      <div><span class="fig">${nb(T.length)}</span><span class="lbl">collectivités territoriales</span><span class="cap">${nb(nCom)} communes · ${nDep} départements · ${nVil} villes · Référentiel ADL</span></div>
      <div><span class="fig">${nb(popT)}</span><span class="lbl">habitants en 2023</span><span class="cap">Somme des communes rapprochées · ANSD</span></div>
      <div><span class="fig">${nb(withFin)}</span><span class="lbl">collectivités avec un compte ${YREF}</span><span class="cap">${nRegTxt(FIN_REGS.length)} sur ${REGIONS.length}</span></div>
      ${regAgg.v!=null?`<div><span class="fig">${pct(Math.round(regAgg.v))}</span><span class="lbl">des recettes prévues encaissées en ${YREF}</span><span class="cap">${regAgg.n} communes contrôlées</span></div>`:''}
    </aside>
  </section>

  <section class="acc-sec">
    <div class="acc-titre"><h2>Explorer par champ d’action</h2></div>
    <div class="acc-champs">
      ${champ('user','Gouvernance locale','Conseils, élus, personnel et état civil des collectivités.',[['annuaire','Annuaire des maires'],['territoires','Fiches des collectivités'],['publications','Synthèses régionales']])}
      ${champ('compare','Finances locales','Budgets, comptes et taux de réalisation des recettes.',[['finances','Recettes et dépenses'],['comparer','Comparer des collectivités'],['indicateurs','Comprendre les indicateurs']])}
      ${champ('map','Territoires et services','Démographie, carte des collectivités, documents de référence.',[['carte','Carte des collectivités'],['territoires','Toutes les collectivités'],['documents','Documents et données']])}
    </div>
  </section>

  ${docs.length?`<section class="acc-sec">
    <div class="acc-titre"><h2>Ressources documentaires</h2><a href="#" data-go="documents">Toute la documentation</a></div>
    <div class="tbl"><table><thead><tr><th>Document</th><th>Type</th><th>Année</th></tr></thead><tbody>
      ${docs.map(d=>`<tr><td>${lien(d,esc(d.t))}</td><td class="muted">${esc(d.ty)}${d.f?' · '+esc((d.f||'').split(' · ').pop()):''}</td><td class="num">${d.y||'<span class="muted">Non renseignée</span>'}</td></tr>`).join('')}
    </tbody></table></div>
  </section>`:''}

  <section class="acc-contact acc-band"><div class="acc-contact-in">
    <div><h2>Une question sur un chiffre ?</h2><p>L’Observatoire répond et corrige les données signalées.</p></div>
    <a href="#" class="btn acc" data-go="apropos">Contacter l’Observatoire</a>
  </div></section>
  </div>`;
}
function legendInline(br,ind){ if(!br.length) return 'aucune donnée'; const f=IND[ind].f; return `paliers ${br.map(v=>f(v)).join(' / ')}`; }

function vTerritoires(){
  const regs=[...new Set(T.map(t=>t.r))].sort((a,b)=>a.localeCompare(b,'fr'));
  let list=T.filter(t=>(S.terrReg==='Toutes'||t.r===S.terrReg)&&(S.terrType==='tous'||t.t===S.terrType));
  if(S.terrData==='oui') list=list.filter(t=>hasData(t.id)); if(S.terrData==='non') list=list.filter(t=>!hasData(t.id));
  list.sort((a,b)=>a.d.localeCompare(b.d,'fr')||a.n.localeCompare(b.n,'fr'));
  return `<div class="stack l">
    <div class="stack"><h1>Territoires</h1><p class="muted">Les ${nb(T.length)} collectivités du référentiel, avec ou sans données. Un code provisoire stable est attribué en attendant les codes officiels ANSD.</p></div>
    ${searchBox('q-terr')}
    <div class="row">
      <label class="field">Région<select id="f-reg"><option>Toutes</option>${regs.map(r=>`<option ${r===S.terrReg?'selected':''}>${r}</option>`).join('')}</select></label>
      <label class="field">Type<select id="f-type">${[['tous','Tous'],['commune','Communes'],['cd','Conseils départementaux'],['ville','Villes']].map(([v,l])=>`<option value="${v}" ${v===S.terrType?'selected':''}>${l}</option>`).join('')}</select></label>
      <label class="field">Données<select id="f-data">${[['tous','Toutes'],['oui','Renseignées'],['non','Pas encore de données']].map(([v,l])=>`<option value="${v}" ${v===S.terrData?'selected':''}>${l}</option>`).join('')}</select></label>
    </div>
    <p class="cap">${nb(list.length)} collectivités affichées</p>
    <div class="tbl"><table><thead><tr><th>Collectivité</th><th>Code</th><th>Département</th><th>Région</th><th class="n">Population 2023</th><th>Données</th><th class="n">Couverture</th></tr></thead><tbody>
    ${list.slice(0,300).map(t=>`<tr class="click" data-open="${t.id}"><td><b>${esc(t.n)}</b> <span class="small muted">${TYPE[t.t]}</span> ${t.pi?'<span class="badge b-pilote">Pilote</span>':''}</td><td class="mono">${t.c}</td><td>${esc(t.d)}</td><td>${esc(t.r)}</td><td class="n">${t.p?nb(t.p):'<span class="muted small">Donnée absente</span>'}</td><td>${hasData(t.id)?badge('controlee','Renseignées'):badge('absente','Pas encore de données')}</td><td class="n">${coverage(t.id)}/12</td></tr>`).join('')}
    </tbody></table></div>${list.length>300?`<p class="cap">300 premières lignes affichées : filtrez par région.</p>`:''}
  </div>`;
}

/* ----- fiche collectivité (F02) */
function vFiche(){
  const t=TI[S.tid]; if(!t) return '<p>Collectivité introuvable.</p>';
  const cov=coverage(t.id); const pop=latest(t.id,'IND-01');
  const tabs=[['synthese','Synthèse'],['finances','Finances'],['gouvernance','Gouvernance et services'],['transparence','Transparence'],['documents','Documents']];
  let body='';
  if(S.impr) body=[['Synthèse',ficheSynthese],['Finances',ficheFinances],['Gouvernance et services',ficheGouv],['Transparence',ficheTransp]].map(([h,f])=>`<section class="impr-section stack"><h2>${h}</h2>${f(t)}</section>`).join('')
    +`<p class="cap impr-pied">Fiche ${esc(t.n)} (${esc(t.c)}) · ONDDL, données version ${D.meta.version} du ${new Date(D.meta.genere).toLocaleDateString('fr-FR')} · éditée le ${new Date().toLocaleDateString('fr-FR')} · ${esc(location.origin)}/territoires/${esc(t.id)}</p>`;
  else if(S.tab==='synthese') body=ficheSynthese(t);
  else if(S.tab==='finances') body=ficheFinances(t);
  else if(S.tab==='gouvernance') body=ficheGouv(t);
  else if(S.tab==='transparence') body=ficheTransp(t);
  else if(S.tab==='documents') body=ficheDocs(t);
  const mini=mapSVG({ind:'IND-02',year:YREF,level:'dep',small:true,highlight:t.d}).svg;
  return `
  <section class="fhead"><div class="wrap">
    <div class="stack">
      <div class="crumbs"><button type="button" data-go="territoires">Territoires</button><span>›</span><span>Rég. ${esc(t.r)}</span><span>›</span><span>Dépt. ${esc(t.d)}</span></div>
      <div class="row" style="gap:10px"><h1>${t.t==='commune'?'Commune de ':''}${esc(t.n)}</h1>${t.pi?'<span class="badge b-pilote">Commune pilote</span>':''}</div>
      <div class="row small muted" style="gap:14px"><span>${TYPE[t.t]}</span><span class="mono">${esc(t.c)}</span><span>Rattachement : ${t.t==='commune'?`Dépt. ${esc(t.d)} → `:''}Rég. ${esc(t.r)}</span></div>
      <div class="facts">
        <div><span class="cap">POPULATION ${pop?pop.y:''}</span><b>${pop?nb(pop.v)+' hab.':'—'}</b><span class="cap">${pop?'ANSD':'Donnée absente'}</span></div>
        <div><span class="cap">COUVERTURE</span><b>${cov}/12 indicateurs</b><span class="cap">seuil de réception : 8/12</span></div>
        <div><span class="cap">${t.t==='cd'?'PRÉSIDENT':'MAIRE'}</span><b style="font-size:16px">${D.maires?.[t.id]?.nom?esc(D.maires[t.id].nom):t.t!=='cd'?'À renseigner':'—'}</b><span class="cap">${D.maires?.[t.id]?.nom?'Annuaire : vérifié (vie-publique)':t.t!=='cd'?'Annuaire : identité non encore vérifiée':''}</span></div>
      </div>
      <div class="actionbar">
        <button class="btn pri" type="button" id="a-cmp">${ic('compare')}Comparer</button>
        <button class="btn" type="button" id="a-pdf">${ic('doc')}Fiche (PDF)</button>
        <button class="btn" type="button" id="a-fiche">${ic('dl')}Fiche (CSV)</button>
        <button class="btn" type="button" id="a-sig">${ic('flag')}Signaler une erreur</button>
      </div>
    </div>
    <div class="mini map"><div style="max-width:260px">${mini}</div><p class="cap">Département de ${esc(t.d)} · limites communales officielles non disponibles</p></div>
  </div></section>
  ${S.impr?'':`<div class="tabs" role="tablist">${tabs.map(([k,l])=>`<button role="tab" type="button" aria-selected="${S.tab===k}" data-tab="${k}">${l}</button>`).join('')}</div>`}
  ${body}`;
}
const tileAttr=ind=>`data-indinfo="${ind}" role="button" tabindex="0" aria-haspopup="dialog" title="Voir la fiche de l’indicateur" aria-label="${esc(IND[ind].n)} : voir la définition"`;
function tileFor(t,ind){
  const d=IND[ind]; const L=latest(t.id,ind);
  if(d.nc) return `<div class="tile" ${tileAttr(ind)}><div class="top"><span class="code">${ind}</span>${badge('non_collectee')}</div><span class="nm">${d.n}</span><span class="fig none">Non collectée</span><span class="cap">Collecte prévue avant le 26 mars 2027</span></div>`;
  if(!L){ const any=O[t.id]?.[ind]; const last=any?Object.entries(any).sort().pop():null; const s=last?last[1].s:'absente';
    return `<div class="tile" ${tileAttr(ind)}><div class="top"><span class="code">${ind}</span>${badge(s==='non_calculable'?'non_calculable':'absente')}</div><span class="nm">${d.n}</span><span class="fig none">${s==='non_calculable'?'Non calculable':'Donnée absente'}</span><span class="cap">${esc(last?NOTE(last[1].n)||'':'Aucune source pour cette collectivité')}</span></div>`; }
  return `<div class="tile" ${tileAttr(ind)}><div class="top"><span class="code">${ind}</span>${badge(L.s)}</div><span class="nm">${d.n}</span><span class="fig">${d.f(L.v)}</span><span class="cap">${L.y} · ${esc(shortSrc(SRC(L.src)))}</span>${L.n!=null?`<span class="small" style="color:var(--warning)">${esc(NOTE(L.n))}</span>`:''}</div>`;
}
const shortSrc=s=>s.replace(/\s*\([^()]*\.xls[xb]?\)\s*$/,'').replace(/\.xlsx.*/,'').replace(/^Calculé : .*/,'Calcul ONDDL');
function ficheSynthese(t){
  const r=latestOk(t.id,'IND-06'), rec=latestOk(t.id,'IND-02');
  let reading='';
  if(r&&rec){ const per=Math.round(r.v); reading=`Sur 100 F de recettes prévues, ${per} F ont été encaissés en ${r.y}.`; }
  return `<div class="stack l">
    ${reading?`<p class="reading">${reading}</p>`:''}
    <div class="grid g4">${ORDER.map(i=>tileFor(t,i)).join('')}</div>
    <div class="notice explain">${ic('info')}<div><strong>Ce que ces chiffres ne disent pas</strong>Une valeur « À vérifier » a déclenché une règle de contrôle (variation de plus de 50 %, total incohérent…). Elle reste affichée avec son alerte et n'entre pas dans les agrégats départementaux.</div></div>
  </div>`;
}
function ficheFinances(t){
  const rows=YEARS.map(y=>{ const o=obs(t.id,'IND-02',y); const d=o?.d; return {label:y,a:d?d.rec_p:null,b:o&&o.v!=null?o.v:null,warn:o?.s==='a_verifier',o}; });
  const rowsD=YEARS.map(y=>{ const o=obs(t.id,'IND-02',y); const d=o?.d; return {label:y,a:d?d.dep_p:null,b:o&&o.v!=null&&d?d.dep_e:null,warn:o?.s==='a_verifier'}; });
  if(rows.every(r=>r.a==null&&r.b==null)) return `<div class="notice info">${ic('info')}<div><strong>Pas encore de données financières</strong>Aucune synthèse de finances locales n'est disponible pour ${esc(t.n)}. La région ${esc(t.r)} ${FIN_REGS.includes(t.r)?'est couverte, mais cette collectivité n\'y figure pas':`n'est pas encore couverte par les synthèses publiées (${FIN_REGS.length} régions sur ${REGIONS.length})`}.</div></div>`;
  const L=latestOk(t.id,'IND-02')||latest(t.id,'IND-02'); const d=L?.d;
  const ratio=lineChart([
    {n:'Réalisation des recettes',c:'var(--cat-1)',pts:YEARS.map(y=>{const o=obs(t.id,'IND-06',y);return [y,o?.v??null,o?.s];})},
    {n:'Exécution des dépenses',c:'var(--cat-2)',pts:YEARS.map(y=>{const o=obs(t.id,'IND-07',y);return [y,o?.v??null,o?.s];})},
    {n:'Part des transferts',c:'var(--cat-3)',pts:YEARS.map(y=>{const o=obs(t.id,'IND-05',y);return [y,o?.v??null,o?.s];})},
  ],{unit:'%'});
  const tbl=`<div class="tbl"><table><caption>Montants et statuts par exercice (FCFA)</caption><thead><tr><th>Exercice</th><th class="n">Recettes prévues</th><th class="n">Recettes réalisées</th><th class="n">dont propres</th><th class="n">dont transferts</th><th class="n">Dépenses exécutées</th><th class="n">dont investissement</th><th>Statut</th></tr></thead><tbody>
    ${YEARS.map(y=>{const o=obs(t.id,'IND-02',y); const d=o?.d; if(!o) return `<tr><td>${y}</td><td colspan="6" class="muted">Donnée absente</td><td>${badge('absente')}</td></tr>`;
      if(o.v==null) return `<tr><td>${y}</td><td class="n">${d?nb(d.rec_p):''}</td><td colspan="5" class="muted small">${esc(NOTE(o.n))}</td><td>${badge('absente')}</td></tr>`;
      return `<tr><td>${y}</td><td class="n">${nb(d.rec_p)}</td><td class="n"><b>${nb(d.rec_e)}</b></td><td class="n">${nb(d.prop_e)}</td><td class="n">${nb(d.tr_e)}</td><td class="n">${nb(d.dep_e)}</td><td class="n">${nb(d.di_e)}</td><td>${badge(o.s)}${o.n!=null?`<div class="small muted" style="white-space:normal;min-width:180px">${esc(NOTE(o.n))}</div>`:''}</td></tr>`;}).join('')}
  </tbody></table></div>`;
  const src=L?SRC(L.src):'';
  const prop=d&&d.rec_e?Math.round(100*d.prop_e/d.rec_e):null;
  return `<div class="stack l">
    ${L&&L.s!=='a_verifier'&&d&&d.rec_e?`<p class="reading">En ${L.y}, ${esc(t.n)} a encaissé ${fcfa(d.rec_e)} hors reports, dont ${prop} % de ressources propres et ${Math.round(100*d.tr_e/d.rec_e)} % de transferts de l'État.</p>`:''}
    <div class="grid g2">
      <div class="card stack"><h3>Recettes : prévu et réalisé <abbr title="Recette prévue : montant inscrit au budget. Recette recouvrée : montant effectivement encaissé." style="cursor:help">${ic('info')}</abbr></h3>${colChart(rows,{keys:['Prévu (budget)','Réalisé (recouvré)']})}<p class="cap">Hors reports à nouveau · Source : ${esc(src.split(' › ')[0])}</p></div>
      <div class="card stack"><h3>Dépenses : crédits et exécution</h3>${colChart(rowsD,{keys:['Crédits prévus','Exécuté']})}<p class="cap">Stade d'exécution non précisé dans la source</p></div>
    </div>
    ${d&&L.s!=='a_verifier'?`<div class="grid g3">
      ${axis('Fonctionnement / investissement',[['Fonctionnement',d.rf_e,'var(--cat-2)'],['Investissement',d.ri_e,'var(--cat-1)']],'Recettes réalisées '+L.y)}
      ${axis('Ressources propres / transferts',[['Ressources propres (chap. 70–74)',d.prop_e,'var(--cat-1)'],['Transferts (chap. 75 et 10)',d.tr_e,'var(--cat-3)'],['Autres',Math.max(0,d.rec_e-d.prop_e-d.tr_e),'var(--data-planned)']],'Recettes réalisées '+L.y)}
      ${axis('Transferts par fonds',[['FDD (dotation de fonctionnement)',d.fdd,'var(--cat-2)'],['FECT et fonds de concours',d.fect,'var(--cat-1)']],'Montants reçus '+L.y)}
    </div>`:''}
    <div class="card stack"><h3>Ratios publiés</h3>${ratio}</div>
    <div class="stack"><div class="row" style="justify-content:space-between"><h3>Structure du budget</h3><button class="btn sm" type="button" data-go="indicateurs">${ic('info')}Définitions des indicateurs</button></div>
      <div class="grid g3">${STRUCT.map(i=>tileFor(t,i)).join('')}</div>
      <p class="cap">Ratios de structure proposés par l'étude de faisabilité de l'ONDDL (ADL, 2014, annexe 7), calculés sur les montants publiés.</p></div>
    ${tbl}
    <div class="row"><button class="btn" type="button" id="csv-fin">${ic('dl')}Exporter ces montants (CSV)</button><span class="cap">Source : ${esc(src)}</span></div>
  </div>`;
}
function axis(title,parts,sub){
  const tot=parts.reduce((s,p)=>s+(p[1]||0),0)||1;
  return `<div class="card stack"><h3>${title}</h3><p class="cap">${sub}</p>
    <div style="display:flex;height:16px;border-radius:4px;overflow:hidden">${parts.map(p=>`<span style="width:${100*(p[1]||0)/tot}%;background:${p[2]}"></span>`).join('')}</div>
    ${parts.map(p=>`<div class="row small" style="justify-content:space-between"><span><i style="display:inline-block;width:10px;height:10px;border-radius:2px;background:${p[2]};margin-right:6px"></i>${p[0]}</span><b class="num">${mf(p[1])} · ${Math.round(100*(p[1]||0)/tot)} %</b></div>`).join('')}</div>`;
}
function ficheServices(t){
  const codes=['IND-18','IND-19','IND-20','IND-21']; const L=latest(t.id,'IND-20')||latest(t.id,'IND-18');
  if(!codes.some(c=>latest(t.id,c))) return `<section class="stack"><h2>Équipements scolaires et sanitaires</h2><div class="notice info">${ic('info')}<div><strong>Pas encore d’inventaire</strong>Les inventaires d’équipements publiés couvrent ${nRegTxt(regAvec('IND-20').length)} ; ${esc(t.n)} n’y figure pas encore.</div></div></section>`;
  const note=(o=>o&&o.n!=null?NOTE(o.n):'')(latest(t.id,'IND-20'));
  return `<section class="stack"><h2>Équipements scolaires et sanitaires</h2>
    <div class="grid g4">${codes.map(c=>tileFor(t,c)).join('')}</div>
    <p class="cap">Inventaire de l’ARD${L?' · '+L.y:''}. Écoles et postes publics fonctionnels ; cases de santé et structures privées non comptées.${note?' '+esc(note):''}</p></section>`;
}
function ficheGouv(t){
  const o=O[t.id]||{};
  if(!o['GOV-PERS']&&!o['GOV-ELUS']) return `<div class="stack l"><div class="notice info">${ic('info')}<div><strong>Pas encore de données de gouvernance</strong>Les synthèses gouvernance publiées couvrent ${nRegTxt(GOV_REGS.length)} ; ${esc(t.n)} n'y figure pas encore.</div></div>${ficheServices(t)}</div>`;
  const g=k=>latest(t.id,k);
  const P=g('GOV-PERS'),E=g('GOV-ELUS'),Se=g('IND-11'),De=g('GOV-DELIB'),Ec=g('GOV-EC');
  const card=(title,L,main,sub)=>`<div class="tile"><div class="top"><span class="nm">${title}</span>${L?badge(L.s):badge('absente')}</div><span class="fig">${L?main:'—'}</span><span class="cap">${L?sub:'Donnée absente'}</span>${L&&L.n!=null?`<span class="small" style="color:var(--warning)">${esc(NOTE(L.n))}</span>`:''}</div>`;
  const elusRows=YEARS_GOV.map(y=>{const e=obs(t.id,'GOV-ELUS',y),p=obs(t.id,'GOV-PERS',y),s=obs(t.id,'IND-11',y);return `<tr><td>${y}</td><td class="n">${p?nb(p.v):'—'}</td><td class="n">${p&&p.f!=null?nb(p.f):'—'}</td><td class="n">${e?nb(e.h+e.f):'—'}</td><td class="n">${e?pct(e.v):'—'}</td><td class="n">${s?nb(s.v):'—'}</td></tr>`;}).join('');
  return `<div class="stack l">
    <div class="grid g4">
      ${card('Personnel de la collectivité',P,P?nb(P.v)+' agents':'',P?`${P.y} · ${nb(P.f)} femmes, ${nb(P.h)} hommes`:'')}
      ${card(t.t==='cd'?'Conseillères départementales':'Conseillères municipales',E,E?pct(E.v):'',E?`${E.y} · ${nb(E.f)} femmes sur ${nb(E.h+E.f)} élus`:'')}
      ${card('Sessions du conseil',Se,Se?nb(Se.v)+' sessions':'',Se?`${Se.y} · comptes rendus non collectés`:'')}
      ${card('Délibérations soumises',De,De?nb(De.v):'',De?`${De.y} · ${De.rej!=null?nb(De.rej)+' rejetée(s)':'rejets non renseignés'}`:'')}
      ${card('Enfants de 12 mois enregistrés',Ec,Ec?pct(Ec.v):'',Ec?`${Ec.y} · état civil (4SB)`:'')}
    </div>
    <div class="tbl"><table><caption>Séries déclarées dans la synthèse gouvernance</caption><thead><tr><th>Année</th><th class="n">Agents</th><th class="n">dont femmes</th><th class="n">Conseillers</th><th class="n">Part de conseillères</th><th class="n">Sessions</th></tr></thead><tbody>${elusRows}</tbody></table></div>
    <p class="cap">Source : ${esc(SRC((P||E||Se||{}).src))}</p>
    ${ficheServices(t)}
  </div>`;
}
function ficheTransp(t){
  return `<div class="stack l"><div class="grid g3">${['IND-09','IND-10','IND-11'].map(i=>tileFor(t,i)).join('')}</div>
  <div class="notice warn">${ic('alert')}<div><strong>Collecte à organiser</strong>La publication du budget et des comptes n'existe dans aucun fichier source. Le circuit F07 prévoit une saisie avec pièce justificative (lien ou PDF) et date de vérification.</div></div></div>`;
}
function ficheDocs(t){
  const docs=D.docs.filter(d=>d.z==='National'||norm(d.z).includes(norm(t.r))||(d.z==='Pôle Casamance'&&['Kolda','Sédhiou','Ziguinchor'].includes(t.r)));
  return `<div class="stack"><p class="muted">${docs.length} documents couvrent ce territoire (rattachement régional ou national).</p>${docTable(docs)}</div>`;
}

/* ----- carte et tableau (F03) */
let mfEntree=false, mfPanKey=null, mfVB=null, mfTimer=null;
const prevFill={};
function vCarte(){
  const inds=ALL.filter(i=>IND[i].map);
  if(S.mapLevel==='pole'&&!POLES.length) S.mapLevel='reg';
  const m=mapSVG({ind:S.mapInd,year:S.mapYear,level:S.mapLevel,selDep:S.mapSel});
  const geo=S.mapLevel==='dep'?D.geoDep:D.geoReg;
  const rows=(S.mapLevel==='pole'?POLES.map(p=>({g:{nom:p.nom},x:aggregate(poleCommunes[p.nom],S.mapInd,S.mapYear)})):geo.map(g=>({g,x:m.vals[g.nom]}))).sort((a,b)=>(b.x?.v??-1)-(a.x?.v??-1));
  const f=IND[S.mapInd].f;
  const sel=S.mapSel&&m.vals[S.mapSel]?{g:geo.find(g=>g.nom===S.mapSel),x:m.vals[S.mapSel]}:null;
  let selHtml='';
  if(sel&&S.mapLevel==='dep'&&sel.g.dep){ const ids=depCommunes[sel.g.reg+'|'+sel.g.dep]||[];
    selHtml=`<div class="card stack"><div class="row" style="justify-content:space-between"><h3>Département de ${esc(sel.g.dep)}</h3><button class="btn sm" type="button" id="m-clear">Effacer</button></div>
    <p>${sel.x.v!=null?`<b>${f(sel.x.v)}</b> ${IND[S.mapInd].sv?'(dernier inventaire)':'en '+S.mapYear} · ${sel.x.n}/${sel.x.N} communes contrôlées`:'Donnée absente pour cet exercice'}</p>
    <div class="tbl"><table><thead><tr><th>Commune</th><th class="n">${IND[S.mapInd].n}</th><th>Statut</th></tr></thead><tbody>${ids.map(id=>{const o=IND[S.mapInd].sv?latest(id,S.mapInd):obs(id,S.mapInd,S.mapYear);return `<tr class="click" data-open="${id}"><td>${esc(TI[id].n)}</td><td class="n">${o&&o.v!=null?f(o.v):''}</td><td>${o?badge(o.s,o.s==='absente'?'Absente':null):badge('absente','Absente')}</td></tr>`;}).join('')}</tbody></table></div></div>`; }
  const FULL=S.mapFull;
  const side=FULL?mfPanneau(m,geo,rows,f):`${selHtml||`<div class="notice explain">${ic('info')}<div><strong>${IND[S.mapInd].n}</strong>${IND[S.mapInd].def}</div></div>`}
      <div class="tbl" style="max-height:460px;overflow:auto"><table><thead><tr><th>${{dep:'Département',reg:'Région',pole:'Pôle territorial'}[S.mapLevel]}</th><th class="n">Valeur ${S.mapYear}</th><th class="n">Couverture</th></tr></thead><tbody>
        ${rows.map(({g,x})=>`<tr class="click ${S.mapSel===g.nom?'hl':''}" data-sel="${esc(g.nom)}"><td>${esc(g.dep||g.nom)}</td><td class="n">${x&&x.v!=null?f(x.v):'<span class="muted">Donnée absente</span>'}</td><td class="n">${x?`${x.n}/${x.N}`:''}</td></tr>`).join('')}
      </tbody></table></div>
      <button class="btn sm" type="button" id="m-csv" style="align-self:flex-start">${ic('dl')}Exporter le tableau (CSV)</button>`;
  const YS=[...YEARS].sort();
  const timeline=FULL&&!IND[S.mapInd].sv?`<div class="mf-time" role="group" aria-label="Exercice">${YS.map(y=>`<button type="button" data-myear="${y}" class="${y===S.mapYear?'on':''}" aria-pressed="${y===S.mapYear}">${y}</button>`).join('')}<span class="mf-prog" style="--k:${YS.indexOf(S.mapYear)};--n:${YS.length}"></span></div>`:'';
  return `<div class="stack l">
    <div class="stack"><h1>Carte et tableau</h1><p class="muted">Carte, légende et tableau sont synchronisés. Les ratios départementaux sont recalculés à partir des montants des communes contrôlées.</p></div>
    <div class="mapwrap${FULL?' full':''}${FULL&&mfEntree?' enter':''}" id="mapwrap">
    ${FULL?`<div class="mf-head"><div class="stack" style="gap:2px;min-width:0"><span class="cap">ONDDL · Carte ${{dep:'par département',reg:'par région',pole:'par pôle territorial'}[S.mapLevel]}</span><strong class="mf-title">${S.mapInd} · ${esc(IND[S.mapInd].n)}</strong></div><button class="btn sm" type="button" id="m-full">${ic('shrink')}Quitter le plein écran</button></div>`:''}
    <div class="row mf-ctrl">
      <label class="field">Indicateur<select id="m-ind">${inds.map(i=>`<option value="${i}" ${i===S.mapInd?'selected':''}>${i} · ${IND[i].n}</option>`).join('')}</select></label>
      <label class="field">Exercice<select id="m-year">${YEARS.map(y=>`<option ${y===S.mapYear?'selected':''}>${y}</option>`).join('')}</select></label>
      <label class="field">Niveau<select id="m-lvl"><option value="dep" ${S.mapLevel==='dep'?'selected':''}>Département</option><option value="reg" ${S.mapLevel==='reg'?'selected':''}>Région</option>${POLES.length?`<option value="pole" ${S.mapLevel==='pole'?'selected':''}>Pôle territorial</option>`:''}</select></label>
      ${FULL&&!IND[S.mapInd].sv&&YS.length>1?`<button class="btn sm${S.mapPlay?' pri':''}" type="button" id="m-play" style="align-self:flex-end">${ic(S.mapPlay?'pause':'play')}${S.mapPlay?'Pause':`Animer ${YS[0]} → ${YS[YS.length-1]}`}</button>`:''}
      ${FULL?'':`<button class="btn sm" type="button" id="m-full" style="align-self:flex-end;margin-left:auto">${ic('expand')}Plein écran</button>`}
    </div>
    ${timeline}
    <div class="split" id="map-grid">
      <div class="card stack map" style="position:relative" id="mapbox">${m.svg}<div class="tip" id="tip" hidden></div>
        <div class="legend">${S.mapLevel==='pole'?rows.filter(r=>r.x&&r.x.v!=null).map(({g,x})=>`<span class="it"><span class="sw" style="background:var(--seq-${m.cls(x.v)})"></span>Pôle ${esc(g.nom)} : ${f(x.v)}</span>`).join(''):m.br.length?[0,1,2,3,4].map(i=>`<span class="it"><span class="sw" style="background:var(--seq-${i+1})"></span>${i===0?'≤ '+f(m.br[0]):i===4?'> '+f(m.br[3]):f(m.br[i-1])+' – '+f(m.br[i])}</span>`).join(''):''}<span class="it"><span class="sw" style="background:repeating-linear-gradient(45deg,var(--no-data) 0 3px,var(--surface-200) 3px 7px)"></span>Donnée absente</span></div>
        <p class="cap">Limites : geoBoundaries gbOpen SEN ${S.mapLevel==='dep'?'ADM2':'ADM1'} (CC BY 4.0), non officielles. Limites communales à obtenir auprès de l'ANSD.${S.mapLevel==='pole'?` Pôles publiés : ${POLES.map(p=>`${esc(p.nom)} (${p.regs.map(esc).join(', ')})`).join(' ; ')}. Régions hors pôle publié : hachurées.`:''}</p>
      </div>
      <div class="stack mf-side">${side}</div>
    </div>
    </div>
  </div>`;
}

/* ----- carte plein écran : panneau de détail (pays → département/région → commune) */
function mfIdsDe(g){ if(!g) return []; if(S.mapLevel==='dep') return depCommunes[g.reg+'|'+g.dep]||[]; if(S.mapLevel==='reg'){ const r=Object.keys(regCommunes).find(r=>norm(r)===norm(g.nom)); return regCommunes[r]||[]; } return []; }
function mfPanneau(m,geo,rows,f){
  const d=IND[S.mapInd], g=S.mapSel?geo.find(x=>x.nom===S.mapSel):null, x=g?m.vals[g.nom]:null;
  const t=S.mapCom?TI[S.mapCom]:null;
  const key=(S.mapSel||'')+'|'+(S.mapCom||''); const anim=key!==mfPanKey?' anim':''; mfPanKey=key;
  const nomG=g?(S.mapLevel==='dep'?'Département de '+(g.dep||g.nom):(S.mapLevel==='pole'&&x&&x.pole?'Pôle '+x.pole:'Région de '+g.nom)):'';
  const crumbs=`<nav class="mf-crumbs" aria-label="Niveau de détail"><button type="button" data-mf="root" ${!g?'aria-current="page"':''}>Sénégal</button>${g?`<span>›</span><button type="button" data-mf="sel" ${!t?'aria-current="page"':''}>${esc(g.dep||g.nom)}</button>`:''}${t?`<span>›</span><span aria-current="page">${esc(t.n)}</span>`:''}</nav>`;
  const val=(id,y)=>d.sv?latest(id,S.mapInd):obs(id,S.mapInd,y);
  if(t){
    const YS=[...YEARS].sort(); const serie=YS.map(y=>[y,obs(t.id,S.mapInd,y)]); const mx=Math.max(...serie.map(([,o])=>o&&o.v!=null?Math.abs(o.v):0),d.u==='%'?100:0)||1;
    const cles=ORDER.filter(c=>!IND[c].nc).map(c=>[c,latest(t.id,c)]);
    return `${crumbs}<div class="mf-pan${anim}">
      <div class="stack" style="gap:4px"><span class="cap">${TYPE[t.t]} · Dépt. ${esc(t.d)} · Région ${esc(t.r)}</span><h2 class="mf-h">${esc(t.n)}</h2>${t.p?`<span class="small muted">${nb(t.p)} habitants</span>`:''}</div>
      <div class="card tight stack"><span class="cap">${esc(d.n)}</span>
        ${d.sv?(()=>{const L=latest(t.id,S.mapInd);return `<b class="mf-big">${L?f(L.v):'—'}</b><span class="cap">${L?'Inventaire '+L.y:'Donnée absente'}</span>`;})():`<div class="mf-bars">${serie.map(([y,o],i)=>`<div class="mf-bar${y===S.mapYear?' cur':''}"><span class="y">${y}</span><span class="tr"><span class="fl" style="--w:${o&&o.v!=null?Math.max(2,Math.abs(o.v)/mx*100):0}%;--i:${i}"></span></span><span class="v">${o&&o.v!=null?f(o.v):'<span class="muted">—</span>'}</span></div>`).join('')}</div>`}
      </div>
      <div class="stack" style="gap:6px"><span class="cap">Indicateurs clés (dernière valeur)</span>
        <div class="mf-keys">${cles.map(([c,L],i)=>`<button type="button" class="mf-key" data-indinfo="${c}" style="--i:${i}"><span class="code">${c}</span><span class="nm">${esc(IND[c].n)}</span><b>${L?IND[c].f(L.v):'<span class="muted">—</span>'}</b>${L?badge(L.s):''}</button>`).join('')}</div></div>
      <div class="row"><button class="btn pri sm" type="button" data-mfopen="${t.id}">${ic('arrow')}Ouvrir la fiche complète</button><button class="btn sm" type="button" data-mf="sel">Retour</button></div>
    </div>`;
  }
  if(g){
    const ids=mfIdsDe(g); const lst=ids.map(id=>({id,o:val(id,S.mapYear)})).sort((a,b)=>(b.o?.v??-Infinity)-(a.o?.v??-Infinity));
    const mx=Math.max(...lst.map(r=>r.o&&r.o.v!=null?Math.abs(r.o.v):0),d.u==='%'?100:0)||1;
    return `${crumbs}<div class="mf-pan${anim}">
      <div class="stack" style="gap:4px"><span class="cap">${esc(d.n)} · ${d.sv?'dernier inventaire':S.mapYear}</span><h2 class="mf-h">${esc(nomG)}</h2></div>
      <div class="mf-kpis"><div><span class="cap">Valeur</span><b class="mf-big">${x&&x.v!=null?f(x.v):'—'}</b></div><div><span class="cap">Couverture</span><b class="mf-big">${x?`${x.n}/${x.N}`:'—'}</b><span class="cap">communes contrôlées</span></div></div>
      ${lst.length?`<div class="stack" style="gap:6px"><span class="cap">Communes · cliquez pour le détail</span><div class="mf-list">${lst.map(({id,o},i)=>`<button type="button" class="mf-row" data-mcom="${id}" style="--i:${i}"><span class="nm">${esc(TI[id].n)}</span><span class="tr"><span class="fl" style="--w:${o&&o.v!=null?Math.max(2,Math.abs(o.v)/mx*100):0}%;--i:${i}"></span></span><span class="v">${o&&o.v!=null?f(o.v):'<span class="muted">—</span>'}</span>${o&&o.s==='a_verifier'?badge('a_verifier',''):''}</button>`).join('')}</div></div>`:`<p class="small muted">Le détail par commune n'est pas disponible à ce niveau.</p>`}
    </div>`;
  }
  const mxR=Math.max(...rows.map(r=>r.x&&r.x.v!=null?Math.abs(r.x.v):0),d.u==='%'?100:0)||1;
  return `${crumbs}<div class="mf-pan${anim}">
    <div class="notice explain">${ic('info')}<div><strong>${esc(d.n)}</strong>${esc(d.def)} <button type="button" class="mf-link" data-indinfo="${S.mapInd}">Fiche de l'indicateur</button></div></div>
    <div class="stack" style="gap:6px"><span class="cap">Classement ${d.sv?'':S.mapYear} · cliquez sur la carte ou une ligne</span><div class="mf-list">${rows.map(({g,x},i)=>`<button type="button" class="mf-row" data-sel="${esc(g.nom)}" style="--i:${i}"><span class="nm">${esc(g.dep||g.nom)}</span><span class="tr"><span class="fl" style="--w:${x&&x.v!=null?Math.max(2,Math.abs(x.v)/mxR*100):0}%;--i:${i}"></span></span><span class="v">${x&&x.v!=null?f(x.v):'<span class="muted">—</span>'}</span></button>`).join('')}</div></div>
    <button class="btn sm" type="button" id="m-csv" style="align-self:flex-start">${ic('dl')}Exporter le tableau (CSV)</button>
  </div>`;
}

/* ----- finances (F05) */
function vFinances(){
  const y=S.mapYear; const regs=Object.keys(regCommunes).sort((a,b)=>a.localeCompare(b,'fr'));
  const rows=regs.map(r=>({r,a:aggregate(regCommunes[r],'IND-06',y)})).filter(x=>x.a.n);
  const tot=aggregate(Object.values(regCommunes).flat(),'IND-02',y);
  return `<div class="stack l">
    <div class="stack"><h1>Finances locales</h1><p class="lead muted">Trois lectures séparées : prévu ou exécuté, fonctionnement ou investissement, ressources propres ou transferts.</p></div>
    <div class="row"><label class="field">Exercice<select id="fy">${YEARS.map(v=>`<option ${v===y?'selected':''}>${v}</option>`).join('')}</select></label></div>
    ${tot.n&&tot.a.rec_p?`<p class="reading">En ${y}, ${tot.n>1?`les ${tot.n} communes contrôlées`:'la commune contrôlée'} des ${nRegTxt(FIN_REGS.length)} couvertes ont encaissé ${fcfa(tot.a.rec_e)} sur ${fcfa(tot.a.rec_p)} prévus, soit ${pct(Math.round(1000*tot.a.rec_e/tot.a.rec_p)/10)}.</p>`:`<p class="reading">Aucun compte publié pour l'exercice ${y}.</p>`}
    <div class="tbl"><table><caption>Agrégats régionaux ${y} · communes au statut contrôlé ou validé</caption><thead><tr><th>Région</th><th class="n">Communes</th><th class="n">Recettes prévues</th><th class="n">Recettes réalisées</th><th class="n">Réalisation</th><th class="n">Part des propres</th><th class="n">Part des transferts</th><th class="n">Invest. / hab.</th></tr></thead><tbody>
      ${rows.map(({r,a})=>{const A=a.a;return `<tr><td><b>${r}</b></td><td class="n">${a.n}/${a.N}</td><td class="n">${nb(A.rec_p)}</td><td class="n">${nb(A.rec_e)}</td><td class="n">${A.rec_p?pct(Math.round(1000*A.rec_e/A.rec_p)/10):'—'}</td><td class="n">${A.rec_e?pct(Math.round(1000*A.prop_e/A.rec_e)/10):'—'}</td><td class="n">${A.rec_e?pct(Math.round(1000*A.tr_e/A.rec_e)/10):'—'}</td><td class="n">${A.pop?nb(A.di_e/A.pop)+' FCFA':''}</td></tr>`;}).join('')}
    </tbody></table></div>
    <div class="tbl"><table><caption>Structure du budget ${y} · ratios recalculés sur les montants des communes contrôlées</caption><thead><tr><th>${POLES.length?'Région ou pôle':'Région'}</th>${STRUCT.map(i=>`<th class="n">${IND[i].n}</th>`).join('')}</tr></thead><tbody>
      ${[...rows.map(({r})=>({nom:r,ids:regCommunes[r]})),...POLES.map(p=>({nom:'Pôle '+p.nom,ids:poleCommunes[p.nom],pole:1}))].map(x=>`<tr${x.pole?' class="hl"':''}><td><b>${esc(x.nom)}</b></td>${STRUCT.map(i=>{const g=aggregate(x.ids,i,y);return `<td class="n">${g.v!=null?pct(Math.round(g.v*10)/10):'—'}</td>`;}).join('')}</tr>`).join('')}
    </tbody></table></div>
    ${POLES.length?`<div class="tbl"><table><caption>Agrégats ${y} par pôle territorial</caption><thead><tr><th>Pôle</th><th>Régions</th><th class="n">Communes</th><th class="n">Recettes prévues</th><th class="n">Recettes réalisées</th><th class="n">Réalisation</th><th class="n">Part des transferts</th></tr></thead><tbody>
      ${POLES.map(p=>{const g=aggregate(poleCommunes[p.nom],'IND-06',y),A=g.a;return `<tr><td><b>${esc(p.nom)}</b></td><td class="small">${p.regs.map(esc).join(', ')}</td><td class="n">${g.n}/${g.N}</td><td class="n">${nb(A.rec_p)}</td><td class="n">${nb(A.rec_e)}</td><td class="n">${A.rec_p?pct(Math.round(1000*A.rec_e/A.rec_p)/10):'—'}</td><td class="n">${A.rec_e?pct(Math.round(1000*A.tr_e/A.rec_e)/10):'—'}</td></tr>`;}).join('')}
    </tbody></table></div>`:''}
    <div class="grid g3">
      <div class="card stack"><h3>Recette prévue, recette recouvrée</h3><p class="small">La recette prévue est inscrite au budget voté. La recette recouvrée est effectivement encaissée. Le taux de réalisation rapporte la seconde à la première.</p></div>
      <div class="card stack"><h3>Transferts reçus</h3><p class="small">Le FDD finance le fonctionnement (chap. 75), le FECT et les fonds de concours financent l'investissement (chap. 10). Seuls les montants reçus sont comptés, pas les notifications.</p></div>
      <div class="card stack"><h3>Reports à nouveau</h3><p class="small">Le report (chap. 12) reprend l'excédent de l'exercice précédent. Il est exclu des recettes réalisées pour ne pas compter deux fois le même argent.</p></div>
    </div>
    ${REGIONS.length>FIN_REGS.length?`<div class="notice warn">${ic('alert')}<div><strong>Couverture</strong>Régions publiées : ${FIN_REGS.join(', ')||'aucune'}. Pas encore de finances locales validées pour ${REGIONS.filter(r=>!FIN_REGS.includes(r)).join(', ')}.</div></div>`:''}
    <div class="row"><button class="btn pri" type="button" data-go="carte">${ic('map')}Voir sur la carte</button><button class="btn" type="button" data-go="comparer">${ic('compare')}Comparer des communes</button></div>
  </div>`;
}

/* ----- comparateur (F04) */
function vComparer(){
  if(!S.cmp.length){ const s=T.find(t=>t.pi&&t.t==='commune'&&hasData(t.id))||COMM.find(t=>hasData(t.id))||COMM[0];
    S.cmp=[s.id,...COMM.filter(x=>x.r===s.r&&x.id!==s.id&&hasData(x.id)&&x.p&&s.p).sort((a,b)=>Math.abs(a.p-s.p)-Math.abs(b.p-s.p)).slice(0,3).map(x=>x.id)]; }
  S.cmp=S.cmp.filter(id=>TI[id]); const ids=S.cmp; const base=TI[ids[0]]; if(!base) return '<p>Aucune collectivité à comparer.</p>'; const f=IND[S.cmpInd].f; const inds=ALL.filter(i=>IND[i].map);
  const it=ids.map(id=>({t:TI[id],o:obs(id,S.cmpInd,S.cmpYear),d:obs(id,'IND-02',S.cmpYear)?.d}));
  const vals=it.filter(x=>x.o&&x.o.v!=null).map(x=>x.o.v); const max=Math.max(1,...vals);
  const incompatible=it.filter(x=>!x.o||x.o.v==null);
  const types=new Set(ids.map(id=>TI[id].t));
  const sugg=COMM.filter(t=>t.r===base.r&&!ids.includes(t.id)&&t.p&&base.p&&Math.abs(t.p-base.p)/base.p<.6&&hasData(t.id)).slice(0,6);
  const cols={'IND-02':[['rec_p','Recettes prévues'],['rec_e','Recettes réalisées']],'IND-03':[['prop_e','Ressources propres'],['rec_e','Recettes réalisées']],'IND-04':[['fdd','FDD'],['fect','FECT et fonds de concours'],['tr_e','Total']],
   'IND-05':[['tr_e','Transferts reçus'],['rec_e','Recettes réalisées']],'IND-06':[['rec_p','Prévisions'],['rec_e','Réalisations']],'IND-07':[['dep_p','Crédits'],['dep_e','Dépenses exécutées']],'IND-08':[['di_e','Dépenses d’investissement']],
   'IND-13':[['di_e','Dépenses d’investissement'],['rf_e','Recettes réelles de fonctionnement']],'IND-14':[['di_e','Dépenses d’investissement'],['dep_e','Dépenses exécutées']],
   'IND-15':[['df_e','Dépenses de fonctionnement'],['dep_e','Dépenses exécutées']],'IND-16':[['fdd','FDD reçu'],['rec_e','Recettes réalisées']],'IND-17':[['prop_e','Ressources propres'],['rec_e','Recettes réalisées']]}[S.cmpInd];
  const vals2=vals.slice().sort((a,b)=>a-b);
  const bo=it[0].o;
  const reading=bo&&bo.v!=null&&vals2.length>1?`En ${S.cmpYear}, ${esc(base.n)} : ${f(bo.v)} ; les autres communes comparées vont de ${f(Math.min(...it.slice(1).filter(x=>x.o?.v!=null).map(x=>x.o.v)))} à ${f(Math.max(...it.slice(1).filter(x=>x.o?.v!=null).map(x=>x.o.v)))}.`:'';
  return `<div class="stack l">
    <div class="stack"><h1>Comparer des collectivités</h1><p class="muted">2 à 4 collectivités de même type, même exercice, même définition. Aucun classement.</p></div>
    <div class="card stack">
      <span class="field">1. Collectivités comparées (${ids.length}/4)</span>
      <div class="row" style="gap:8px">${ids.map((id,i)=>`<span class="chip" aria-pressed="${i===0}">${esc(TI[id].n)}${i===0?' · référence':''}${ids.length>2?`<button type="button" data-rm="${id}" aria-label="Retirer ${esc(TI[id].n)}" style="background:none;border:0;cursor:pointer;color:inherit;font-weight:700;padding:0 0 0 4px">×</button>`:''}</span>`).join('')}</div>
      ${ids.length<4?`<div class="row small"><span class="muted">Suggestions (même type, même région, population proche) :</span>${sugg.map(t=>`<button class="chip" type="button" data-add="${t.id}">+ ${esc(t.n)}</button>`).join('')||'<span class="muted">aucune</span>'}</div><div style="max-width:520px">${searchBox('q-cmp')}</div>`:''}
      <span class="field">2. Indicateur</span>
      <div class="row" style="gap:8px">${inds.map(i=>`<button class="chip" type="button" data-ind="${i}" aria-pressed="${i===S.cmpInd}">${IND[i].n}</button>`).join('')}</div>
      <label class="field" style="max-width:200px">3. Exercice (identique pour tous)<select id="c-year">${YEARS.map(y=>`<option ${y===S.cmpYear?'selected':''}>${y}</option>`).join('')}</select></label>
    </div>
    ${types.size>1?`<div class="notice warn">${ic('alert')}<div><strong>Types différents</strong>Comparez des collectivités de même type.</div></div>`:''}
    <div class="split c2" id="cmp-grid">
      <div class="stack l">
        ${reading?`<p class="reading">${reading}</p>`:''}
        <div class="card stack"><h3>${IND[S.cmpInd].n}, ${S.cmpYear}</h3>
          <div class="hbar">${it.map((x,i)=>`<span>${esc(x.t.n)}</span><span class="tr">${x.o&&x.o.v!=null?`<span class="fl ${i===0?'hi':''}" style="width:${Math.max(1,100*x.o.v/max)}%;${x.o.s==='a_verifier'?'background:var(--warning)':''}"></span>`:'<span class="absent"></span>'}</span><span class="num" style="font-weight:600">${x.o&&x.o.v!=null?f(x.o.v):'Donnée absente'}${x.o?.s==='a_verifier'?' · à vérifier':''}</span>`).join('')}</div>
          <p class="cap">Ordre de sélection, pas de classement · Source : synthèses finances locales ONDDL</p></div>
        <div class="tbl"><table><caption>Montants qui composent l'indicateur (FCFA)</caption><thead><tr><th>Collectivité</th>${cols.map(c=>`<th class="n">${c[1]}</th>`).join('')}${S.cmpInd==='IND-08'?'<th class="n">Population 2023</th>':''}<th class="n">${IND[S.cmpInd].n}</th></tr></thead><tbody>
          ${it.map((x,i)=>`<tr class="${i===0?'hl':''}"><td>${esc(x.t.n)}</td>${cols.map(c=>`<td class="n">${x.d&&x.o?.v!=null?nb(x.d[c[0]]):'<span class="muted">absente</span>'}</td>`).join('')}${S.cmpInd==='IND-08'?`<td class="n">${nb(x.t.p)}</td>`:''}<td class="n"><b>${x.o&&x.o.v!=null?f(x.o.v):'—'}</b></td></tr>`).join('')}
        </tbody></table></div>
        <div class="row"><button class="btn" type="button" id="c-csv">${ic('dl')}Exporter la comparaison (CSV)</button><button class="btn" type="button" id="c-link">${ic('copy')}Copier le récapitulatif</button></div>
      </div>
      <aside class="stack">
        <div class="notice explain">${ic('info')}<div><strong>Ce que ce chiffre ne dit pas</strong>${S.cmpInd==='IND-08'?'Une dépense par habitant plus faible ne signifie pas une mauvaise gestion : elle dépend des compétences exercées et des projets de l’année.':S.cmpInd==='IND-05'?'Une part de transferts élevée reflète souvent une base fiscale étroite, pas une mauvaise gestion.':'Un taux plus faible peut venir de prévisions plus ambitieuses. Regardez aussi les montants.'}</div></div>
        ${incompatible.length?`<div class="notice warn">${ic('alert')}<div><strong>Données incompatibles</strong>${incompatible.map(x=>`${esc(x.t.n)} : ${x.o?esc(NOTE(x.o.n))||'non calculable':'aucun compte '+S.cmpYear}`).join('<br>')}. Le comparateur n'utilise jamais une autre année à la place.</div></div>`:''}
        <div class="card tight stack small"><strong>Définition</strong><span>${IND[S.cmpInd].def}</span></div>
      </aside>
    </div>
  </div>`;
}

/* ----- annuaire (F08) */
function vAnnuaire(){
  const regs=['Toutes',...REGIONS];
  let list=COMM.slice();
  if(S.annReg!=='Toutes') list=list.filter(t=>t.r===S.annReg);
  if(S.annQ) list=list.filter(t=>norm(t.n).includes(norm(S.annQ)));
  const M=D.maires||{}; const nVerif=COMM.filter(t=>M[t.id]?.nom).length;
  const alpha=(a,b)=>a.n.localeCompare(b.n,'fr',{sensitivity:'base'});
  // Tri : commune A→Z (défaut), maire A→Z (identités non renseignées en fin de liste), pilotes d'abord
  const TRIS={commune:alpha,
    maire:(a,b)=>{const x=M[a.id]?.nom, y=M[b.id]?.nom; return (!x)-(!y)||(x&&y?x.localeCompare(y,'fr',{sensitivity:'base'}):0)||alpha(a,b);},
    pilotes:(a,b)=>b.pi-a.pi||alpha(a,b)};
  list.sort(TRIS[S.annTri]||alpha);
  const props=S.annProps;
  const st=id=>{ const p=props.find(x=>x.id===id); return p?p:null; };
  return `<div class="stack l">
    <div class="row" style="justify-content:space-between;align-items:flex-end"><div class="stack"><h1>Annuaire des maires</h1><p class="muted" style="max-width:640px">Qui dirige la commune, depuis quand, et comment joindre la mairie. Un nom n'est publié qu'après vérification sur pièce officielle.</p></div>
      <div class="kpi" style="padding:14px 18px"><span class="fig" style="font-size:26px">${nb(nVerif)} / ${nb(COMM.length)}</span><span class="cap">communes vérifiées dans l'annuaire</span></div></div>
    <div class="notice info">${ic('info')}<div><strong>${nVerif?'Sources':'Données à collecter'}</strong>Les maires en fonction viennent de vie-publique (nominations vérifiées). ${nVerif?'':'Aucune identité n\'y est encore enregistrée pour ces communes. '}Parcours : proposition par la commune, vérification sur pièce par l'ADL, publication.</div></div>
    <div class="row"><label class="field" style="flex:1;min-width:240px">Commune<input id="an-q" type="search" value="${esc(S.annQ)}" placeholder="Nom de la commune"></label>
      <label class="field" style="min-width:200px">Trier par<select id="an-tri">${[['commune','Commune (A → Z)'],['maire','Maire (A → Z)'],['pilotes',"Communes pilotes d'abord"]].map(([v,l])=>`<option value="${v}"${S.annTri===v?' selected':''}>${l}</option>`).join('')}</select></label>
      <div class="row" role="group" aria-label="Région" style="align-self:flex-end">${regs.map(r=>`<button class="chip" type="button" data-areg="${r}" aria-pressed="${S.annReg===r}">${r}</button>`).join('')}</div></div>
    <p class="small muted">${nb(list.length)} commune${list.length>1?'s':''}${list.length>S.annMax?` · ${nb(S.annMax)} affichées`:''}</p>
    <div class="stack">${list.slice(0,S.annMax).map(t=>{const p=st(t.id), m=M[t.id];return `<article class="card tight ann">
      <span style="width:44px;height:44px;border-radius:999px;background:var(--surface-200);display:flex;align-items:center;justify-content:center;color:var(--ink-muted)">${ic('user')}</span>
      <div><b>${m?.nom?esc(m.nom):p?esc(p.nom):'Identité à renseigner'}</b><div class="small muted">Maire de <button type="button" data-open="${t.id}" style="background:none;border:0;padding:0;color:var(--brand);font-weight:600;cursor:pointer;text-decoration:underline">${esc(t.n)}</button> · Dépt. ${esc(t.d)} ${t.pi?'· <span class="badge b-pilote">Pilote</span>':''}</div></div>
      <div class="small"><b>Situation</b><br>${m?.nom?`${esc(m.titre||'En fonction')}${m.depuis?' depuis le '+new Date(m.depuis).toLocaleDateString('fr-FR'):''}`:p?`Proposée le ${p.date} · pièce : ${esc(p.piece)}`:'Pas encore collectée'}</div>
      <div class="stack" style="align-items:flex-end;gap:6px">${m?.nom?badge('validee','Vérifiée'):p?badge('a_verifier','En vérification'):badge('absente','À renseigner')}</div>
    </article>`;}).join('')}</div>
    ${list.length>S.annMax?`<div class="row" style="justify-content:center"><button class="btn" type="button" id="an-plus">Afficher ${nb(Math.min(60,list.length-S.annMax))} de plus</button></div>`:''}
  </div>`;
}

/* ----- documents (F06) */
function docTable(docs){
  return `<div class="tbl"><table><thead><tr><th>Titre</th><th>Producteur</th><th>Année</th><th>Type</th><th>Territoires</th><th>Conditions</th></tr></thead><tbody>${docs.map(d=>`<tr><td><b>${d.url?`<a href="${esc(d.url)}" target="_blank" rel="noopener">${esc(d.t)}</a>`:esc(d.t)}</b><div class="cap">${esc(d.f)}${d.pg?` · ${d.pg} pages`:''}</div></td><td class="small">${esc(d.p)}</td><td>${d.y||'<span class="muted small">Non datée</span>'}</td><td>${esc(d.ty)}</td><td class="small">${esc(d.z)}</td><td class="small muted">${d.c?esc(d.c):d.ty==='Jeu de données'?'Licence ouverte à confirmer':'À préciser par le producteur'}</td></tr>`).join('')}</tbody></table></div>`;
}
function vDocuments(){
  const all=[...D.datasets,...D.docs]; const ths=['Tous',...new Set(all.map(d=>d.th))];
  const list=all.filter(d=>(S.docTh==='Tous'||d.th===S.docTh)&&(!S.docQ||norm(d.t+' '+d.p+' '+d.z).includes(norm(S.docQ))));
  return `<div class="stack l">
    <div class="stack"><h1>Documents et données</h1><p class="muted">Rapports, études et jeux de données, classés par thème, producteur et territoire. Chaque export porte sa citation. Les rapports de l’Observatoire sont aussi présentés dans <a href="#" data-go="publications">Publications</a>.</p></div>
    <div class="row"><label class="field" style="flex:1;min-width:240px">Rechercher<input id="doc-q" type="search" value="${esc(S.docQ)}" placeholder="Titre, producteur, territoire"></label>
      <label class="field">Thème<select id="doc-th">${ths.map(t=>`<option ${t===S.docTh?'selected':''}>${t}</option>`).join('')}</select></label></div>
    <p class="cap">${list.length} ressources</p>
    ${docTable(list)}
    <div class="card stack"><h3>Citer un jeu de données</h3><p class="mono">ONDDL, Observatoire national de la décentralisation et du développement local, données version ${D.meta.version}, ${new Date(D.meta.genere).toLocaleDateString('fr-FR')}.</p></div>
  </div>`;
}

/* ----- carte plein écran : bascule, lecture animée, transitions de couleur, zoom */
function mfNatif(on){ const de=document.documentElement; try{
  if(on){ const rq=de.requestFullscreen||de.webkitRequestFullscreen; if(rq&&!(document.fullscreenElement||document.webkitFullscreenElement)) { const r=rq.call(de); r&&r.catch&&r.catch(()=>{}); } }
  else if(document.fullscreenElement||document.webkitFullscreenElement){ const ex=document.exitFullscreen||document.webkitExitFullscreen; const r=ex&&ex.call(document); r&&r.catch&&r.catch(()=>{}); }
}catch(e){} }
function mfToggle(on,silencieux){ if(S.mapFull===on) return; S.mapFull=on; if(!on){ mfStop(); S.mapCom=null; document.documentElement.classList.remove('mf-lock'); } mfEntree=on; mfVB=null; mfNatif(on); if(!silencieux) render(); }
if(typeof document!=='undefined'&&!document.__mfOk){ document.__mfOk=1;
  document.addEventListener('keydown',e=>{ if(e.key!=='Escape'||!S.mapFull||S.view!=='carte') return; if(document.querySelector('dialog[open]')) return; if(S.mapCom){S.mapCom=null;render();} else if(S.mapSel){S.mapSel=null;render();} else mfToggle(false); });
  const fsc=()=>{ if(!(document.fullscreenElement||document.webkitFullscreenElement)&&S.mapFull&&S.view==='carte'){ mfToggle(false); } };
  document.addEventListener('fullscreenchange',fsc); document.addEventListener('webkitfullscreenchange',fsc); }
function mfPlay(){ const YS=[...YEARS].sort(); let i=YS.indexOf(S.mapYear); if(i<0||i>=YS.length-1) i=-1;
  S.mapPlay=true; const pas=()=>{ i++; if(i>=YS.length){ mfStop(true); return; } S.mapYear=YS[i]; render(); };
  pas(); mfTimer=setInterval(pas,1600); }
function mfStop(rendre){ if(mfTimer){clearInterval(mfTimer);mfTimer=null;} if(S.mapPlay){ S.mapPlay=false; if(rendre) render(); } }
function mfAnimerCouleurs(mb){
  const reduit=window.matchMedia&&matchMedia('(prefers-reduced-motion: reduce)').matches;
  mb.querySelectorAll('path.dep').forEach(p=>{ const k=S.mapLevel+'|'+p.dataset.k, nv=p.getAttribute('fill'), av=prevFill[k]; prevFill[k]=nv;
    if(reduit||!av||av===nv||av.startsWith('url')||nv.startsWith('url')) return;
    p.style.transition='none'; p.style.fill=av; p.getBoundingClientRect();
    requestAnimationFrame(()=>{ p.style.transition='fill .7s ease, stroke-width .15s'; p.style.fill=nv; }); });
}
function mfZoom(mb){
  const svg=mb.querySelector('svg'); if(!svg) return; const base=[0,0,1000,D.mapH];
  if(!S.mapFull){ mfVB=null; return; }
  let cible=base; const p=S.mapSel&&[...svg.querySelectorAll('path.dep')].find(x=>x.dataset.k===S.mapSel);
  if(p){ const b=p.getBBox(); const m0=Math.max(b.width,b.height,base[2]*.2), pad=m0*.3; const cx=b.x+b.width/2, cy=b.y+b.height/2; const hh=m0+2*pad, ww=hh*base[2]/base[3]; cible=[cx-ww/2,cy-hh/2,ww,hh];
    const r=base[2]/base[3]; if(cible[2]/cible[3]<r){ const w=cible[3]*r; cible[0]-=(w-cible[2])/2; cible[2]=w; } else { const h=cible[2]/r; cible[1]-=(h-cible[3])/2; cible[3]=h; }
    if(cible[2]>=base[2]) cible=base; else { cible[0]=Math.min(Math.max(cible[0],0),base[2]-cible[2]); cible[1]=Math.min(Math.max(cible[1],0),base[3]-cible[3]); } }
  const depart=mfVB||base; const reduit=window.matchMedia&&matchMedia('(prefers-reduced-motion: reduce)').matches;
  const pose=v=>{ svg.setAttribute('viewBox',v.map(n=>n.toFixed(1)).join(' ')); mfVB=v; };
  if(reduit||depart.every((v,i)=>Math.abs(v-cible[i])<.5)){ pose(cible); return; }
  pose(depart); const t0=performance.now(), dur=750, ease=t=>t<.5?4*t*t*t:1-Math.pow(-2*t+2,3)/2;
  const step=now=>{ if(!svg.isConnected) return; const k=ease(Math.min(1,(now-t0)/dur)); pose(depart.map((v,i)=>v+(cible[i]-v)*k)); if(k<1) requestAnimationFrame(step); };
  requestAnimationFrame(step);
}

/* ============================================================= liaison des événements (vues publiques) */
function bind(root){
  app=root;
  app.querySelectorAll('[data-open]').forEach(b=>b.onclick=()=>openFiche(b.dataset.open));
  app.querySelectorAll('[data-go]').forEach(b=>b.onclick=e=>{ e.preventDefault(); go(b.dataset.go); });
  ['q-home','q-terr'].forEach(id=>{ if(app.querySelector('#'+id)) bindSearch(app,id); });
  const on=(sel,ev,fn)=>{const e=app.querySelector(sel); if(e) e[ev]=fn;};
  // survol des cartes (accueil, fiche) : nom du territoire et valeur ; la carte principale a son propre survol
  app.querySelectorAll('.map').forEach(box=>{ if(box.id==='mapbox'||!box.querySelector('path.dep')) return;
    box.style.position='relative'; let tip=box.querySelector(':scope > .tip'); if(!tip){ tip=document.createElement('div'); tip.className='tip'; tip.hidden=true; box.appendChild(tip); }
    box.querySelectorAll('path.dep').forEach(p=>{ const t=p.querySelector('title'); if(t) t.remove();
      p.onmousemove=e=>{ const r=box.getBoundingClientRect(); tip.hidden=false; tip.style.left=Math.max(0,Math.min(e.clientX-r.left+12,r.width-200))+'px'; tip.style.top=(e.clientY-r.top+12)+'px';
        tip.innerHTML=`<b>${esc(p.dataset.nom||p.dataset.k)}</b>${p.dataset.val?'<br>'+esc(p.dataset.val):''}`; };
      p.onmouseleave=()=>tip.hidden=true; }); });
  // publications : citer
  app.querySelectorAll('[data-cite]').forEach(b=>b.onclick=()=>{ const d=D.docs.find(x=>(x.slug||x.t)===b.dataset.cite); if(d) dialog('Citer cette publication',`<p class="small">Référence à reprendre telle quelle :</p><textarea class="csv" id="cite-ta" readonly>${esc(citation(d))}</textarea><div class="row"><button class="btn pri" type="button" id="cite-c">${ic('copy')} Copier</button></div>`,box=>{ const ta=box.querySelector('#cite-ta'); box.querySelector('#cite-c').onclick=()=>copyText(ta.value,ta); }); });
  // territoires
  on('#f-reg','onchange',e=>{S.terrReg=e.target.value;render();}); on('#f-type','onchange',e=>{S.terrType=e.target.value;render();}); on('#f-data','onchange',e=>{S.terrData=e.target.value;render();});
  // fiche
  app.querySelectorAll('[data-tab]').forEach(b=>b.onclick=()=>{S.tab=b.dataset.tab;H.onglet&&H.onglet(S.tab);render();});
  on('#a-cmp','onclick',()=>{ const t=TI[S.tid]; const peers=COMM.filter(x=>x.r===t.r&&x.id!==t.id&&hasData(x.id)&&x.p&&t.p).sort((a,b)=>Math.abs(a.p-t.p)-Math.abs(b.p-t.p)).slice(0,2).map(x=>x.id); go('comparer',{cmp:[t.id,...peers]}); });
  on('#a-fiche','onclick',()=>{ const t=TI[S.tid]; const rows=[['code_territoire','territoire','indicateur','libelle','annee','valeur','unite','statut','source']];
    ORDER.forEach(i=>{ const ys=O[t.id]?.[i]||{}; Object.keys(ys).sort().forEach(y=>{const o=ys[y]; rows.push([t.c,t.n,i,IND[i].n,y,o.v??'',IND[i].u,ST[o.s][0],SRC(o.src)]);}); });
    csvDialog('Fiche '+t.n,rows,`ONDDL, fiche ${t.n} (${t.c}), version ${D.meta.version}`); });
  on('#a-sig','onclick',()=>signal(TI[S.tid]));
  // Fiche PDF : toutes les sections à la suite, puis la boîte d'impression du navigateur (« Enregistrer en PDF »)
  on('#a-pdf','onclick',()=>{ const fin=()=>{ S.impr=false; document.title=titre; render(); };
    const titre=document.title; S.impr=true; document.title=`Fiche ONDDL – ${TI[S.tid].n}`; render();
    window.addEventListener('afterprint',fin,{once:true}); setTimeout(()=>window.print(),400); });
  // indicateurs : ouvrir la carte sur un indicateur
  if(S.indOpen){ const el=app.querySelector('#ind-'+S.indOpen); S.indOpen=null; if(el) setTimeout(()=>el.scrollIntoView({block:'start',behavior:'smooth'}),60); }
  app.querySelectorAll('[data-indinfo]').forEach(b=>{ b.onclick=()=>ficheIndDialog(b.dataset.indinfo); b.onkeydown=e=>{ if(e.key==='Enter'||e.key===' '){ e.preventDefault(); ficheIndDialog(b.dataset.indinfo); } }; });
  app.querySelectorAll('[data-mapind]').forEach(b=>b.onclick=()=>{ S.mapInd=b.dataset.mapind; go('carte'); });
  on('#ind-th','onchange',e=>{S.indTh=e.target.value;render();});
  on('#csv-fin','onclick',()=>{ const t=TI[S.tid]; const rows=[['annee','recettes_prevues','recettes_realisees','ressources_propres','transferts','depenses_prevues','depenses_executees','investissement_execute','statut']];
    YEARS.forEach(y=>{const o=obs(t.id,'IND-02',y); const d=o?.d; rows.push([y,d?.rec_p??'',o?.v??'',o?.v!=null?d.prop_e:'',o?.v!=null?d.tr_e:'',d?.dep_p??'',o?.v!=null?d.dep_e:'',o?.v!=null?d.di_e:'',o?ST[o.s][0]:'Donnée absente']);});
    csvDialog('Finances de '+t.n,rows,`ONDDL, finances locales ${t.n}, version ${D.meta.version}`); });
  // carte
  on('#m-ind','onchange',e=>{mfStop();S.mapInd=e.target.value;S.mapCom=null;render();}); on('#m-year','onchange',e=>{mfStop();S.mapYear=+e.target.value;render();}); on('#m-lvl','onchange',e=>{mfStop();S.mapLevel=e.target.value;S.mapSel=null;S.mapCom=null;render();});
  on('#m-clear','onclick',()=>{S.mapSel=null;render();});
  app.querySelectorAll('[data-sel]').forEach(r=>r.onclick=()=>{S.mapSel=r.dataset.sel;S.mapCom=null;render();});
  on('#m-full','onclick',()=>mfToggle(!S.mapFull));
  on('#m-play','onclick',()=>S.mapPlay?mfStop(true):mfPlay());
  app.querySelectorAll('[data-myear]').forEach(b=>b.onclick=()=>{mfStop();S.mapYear=+b.dataset.myear;render();});
  app.querySelectorAll('[data-mf]').forEach(b=>b.onclick=()=>{ if(b.dataset.mf==='root'){S.mapSel=null;S.mapCom=null;} else S.mapCom=null; render(); });
  app.querySelectorAll('[data-mcom]').forEach(b=>b.onclick=()=>{S.mapCom=b.dataset.mcom;render();});
  app.querySelectorAll('[data-mfopen]').forEach(b=>b.onclick=()=>{ const id=b.dataset.mfopen; mfToggle(false,true); openFiche(id); });
  if(S.view!=='carte'){ if(S.mapPlay) mfStop(); if(S.mapFull) mfToggle(false,true); }
  document.documentElement.classList.toggle('mf-lock',!!(S.mapFull&&S.view==='carte'));
  mfEntree=false;
  const mb=app.querySelector('#mapbox');
  if(mb){ const tip=mb.querySelector('#tip'); const m=mapSVG({ind:S.mapInd,year:S.mapYear,level:S.mapLevel});
    mb.querySelectorAll('path.dep').forEach(p=>{ p.onclick=()=>{ if(S.mapSel===p.dataset.k&&S.mapFull&&!S.mapCom){S.mapSel=null;} else S.mapSel=p.dataset.k; S.mapCom=null; tip.hidden=true; render();};
      p.onmousemove=e=>{ const x=m.vals[p.dataset.k]; const r=mb.getBoundingClientRect(); tip.hidden=false; tip.style.left=Math.min(e.clientX-r.left+12,r.width-250)+'px'; tip.style.top=(e.clientY-r.top+12)+'px';
        tip.innerHTML=`<b>${esc(p.dataset.nom||p.dataset.k)}</b><br>${x&&x.v!=null?IND[S.mapInd].f(x.v)+' · '+S.mapYear:'Donnée absente'}<br><span class="cap">${x?x.n+'/'+x.N+' communes · ':''}Synthèses ONDDL</span>`; };
      p.onmouseleave=()=>tip.hidden=true; });
    mfAnimerCouleurs(mb); mfZoom(mb);
    const pan=app.querySelector('.mf-pan.anim'); if(pan&&S.mapFull&&(S.mapSel||S.mapCom)&&window.innerWidth<=900){ const w=app.querySelector('#mapwrap'); w&&w.scrollTo({top:pan.closest('.mf-side').offsetTop-12,behavior:'smooth'}); } }
  on('#m-csv','onclick',()=>{ const geo=S.mapLevel==='dep'?D.geoDep:D.geoReg; const rows=[['territoire','indicateur','annee','valeur','unite','communes_couvertes','communes_total']];
    if(S.mapLevel==='pole'){ POLES.forEach(p=>{ const x=aggregate(poleCommunes[p.nom],S.mapInd,S.mapYear); rows.push(['Pôle '+p.nom,S.mapInd,S.mapYear,x.v==null?'':Math.round(x.v*10)/10,IND[S.mapInd].u,x.n,x.N]); }); csvDialog('Carte '+IND[S.mapInd].n+' '+S.mapYear,rows,`ONDDL, ${IND[S.mapInd].n} ${S.mapYear} par pôle, version ${D.meta.version}`); return; }
    geo.forEach(g=>{ const ids=S.mapLevel==='dep'?(depCommunes[g.reg+'|'+g.dep]||[]):(regCommunes[Object.keys(regCommunes).find(r=>norm(r)===norm(g.nom))]||[]); const x=aggregate(ids,S.mapInd,S.mapYear); rows.push([g.dep||g.nom,S.mapInd,S.mapYear,x.v==null?'':Math.round(x.v*10)/10,IND[S.mapInd].u,x.n,x.N]); });
    csvDialog('Carte '+IND[S.mapInd].n+' '+S.mapYear,rows,`ONDDL, ${IND[S.mapInd].n} ${S.mapYear}, version ${D.meta.version}`); });
  // finances
  on('#fy','onchange',e=>{S.mapYear=+e.target.value;render();});
  // comparer
  app.querySelectorAll('[data-ind]').forEach(b=>b.onclick=()=>{S.cmpInd=b.dataset.ind;render();});
  app.querySelectorAll('[data-add]').forEach(b=>b.onclick=()=>{ if(S.cmp.length<4){S.cmp.push(b.dataset.add);render();} });
  app.querySelectorAll('[data-rm]').forEach(b=>b.onclick=()=>{S.cmp=S.cmp.filter(x=>x!==b.dataset.rm);render();});
  on('#c-year','onchange',e=>{S.cmpYear=+e.target.value;render();});
  if(app.querySelector('#q-cmp')){ bindSearch(app,'q-cmp'); const inp=app.querySelector('#q-cmp'); const box=inp.parentElement.querySelector('.sugg');
    inp.addEventListener('input',()=>setTimeout(()=>box.querySelectorAll('button').forEach(b=>b.onclick=()=>{ const t=TI[b.dataset.id]; if(t.t!==TI[S.cmp[0]].t){toast('Choisissez une collectivité de même type');return;} if(!S.cmp.includes(t.id)&&S.cmp.length<4) S.cmp.push(t.id); render(); }),0)); }
  on('#c-csv','onclick',()=>{ const rows=[['territoire','code','indicateur','annee','valeur','unite','statut']]; S.cmp.forEach(id=>{const o=obs(id,S.cmpInd,S.cmpYear); rows.push([TI[id].n,TI[id].c,S.cmpInd,S.cmpYear,o?.v??'',IND[S.cmpInd].u,o?ST[o.s][0]:'Donnée absente']);}); csvDialog('Comparaison',rows,`ONDDL, comparaison ${IND[S.cmpInd].n} ${S.cmpYear}, version ${D.meta.version}`); });
  on('#c-link','onclick',()=>{ const txt=`${IND[S.cmpInd].n} ${S.cmpYear} — `+S.cmp.map(id=>{const o=obs(id,S.cmpInd,S.cmpYear);return TI[id].n+' : '+(o?.v!=null?IND[S.cmpInd].f(o.v):'donnée absente');}).join(' ; ')+' (source : ONDDL)'; copyText(txt); });
  // annuaire
  on('#an-tri','onchange',e=>{S.annTri=e.target.value;S.annMax=60;render();});
  on('#an-plus','onclick',()=>{S.annMax+=60;render();});
  on('#an-q','oninput',e=>{S.annQ=e.target.value;S.annMax=60; clearTimeout(bind.h); bind.h=setTimeout(()=>{render(); setTimeout(()=>{const i=app.querySelector('#an-q'); if(i){i.focus(); i.setSelectionRange(i.value.length,i.value.length);}},0);},250);});
  app.querySelectorAll('[data-areg]').forEach(b=>b.onclick=()=>{S.annReg=b.dataset.areg;S.annMax=60;render();});
  app.querySelectorAll('[data-prop]').forEach(b=>b.onclick=()=>proposeMaire(TI[b.dataset.prop]));
  // documents
  on('#doc-q','oninput',e=>{S.docQ=e.target.value; clearTimeout(bind.h); bind.h=setTimeout(()=>{render(); setTimeout(()=>{const i=app.querySelector('#doc-q'); if(i){i.focus(); i.setSelectionRange(i.value.length,i.value.length);}},0);},250);});
  on('#doc-th','onchange',e=>{S.docTh=e.target.value;render();});
}

/* ----- signalements et propositions : enregistrés dans l'atelier (espace gestion › Signalements) */
async function envoyerSignalement(corps,ok){
  try{ const r=await H.envoyer('/api/public/signalements',corps); $('#dlg').close(); ok(r); }
  catch(e){ toast(e?.data?.statusMessage||e?.statusMessage||'Envoi impossible pour le moment, réessayez plus tard'); }
}
function signal(t){
  const opts=ORDER.map(i=>`<option value="${i}">${i} · ${IND[i].n}</option>`).join('');
  dialog('Signaler une erreur',`<p class="small muted">Le signalement est rattaché à la donnée. Vous recevrez un lien de suivi privé par courriel.</p>
   <label class="field">Donnée concernée<select id="sg-i">${opts}</select></label>
   <label class="field">Ce qui ne va pas<textarea id="sg-m" rows="3" required></textarea></label>
   <label class="field">Votre courriel (facultatif, pour le suivi)<input id="sg-e" type="email"></label>
   <button class="btn pri" type="button" id="sg-ok">Envoyer le signalement</button>`,b=>{ b.querySelector('#sg-ok').onclick=()=>{ const m=b.querySelector('#sg-m').value.trim(); if(!m){ toast('Décrivez l’erreur en une phrase'); return; } const i=b.querySelector('#sg-i').value;
     envoyerSignalement({type:'erreur',collectivite:t.id,objet:`${t.n} · ${i} · ${IND[i].n}`,indicateur:i,message:m,courriel:b.querySelector('#sg-e').value.trim()||null},r=>toast(`Signalement ${r.numero} enregistré · pris en charge sous 5 jours ouvrés`)); }; });
}
// Bouton « Proposer une mise à jour » retiré du site public (7 nov. 2026) : formulaire conservé pour un usage ultérieur (espace contributeurs).
function proposeMaire(t){
  dialog('Proposer une mise à jour · '+t.n,`<p class="small muted">Réservé aux contributeurs de la commune. La proposition est vérifiée par l'ADL avant publication (sous 10 jours ouvrés).</p>
   <label class="field">Prénom et nom du maire<input id="pm-n"></label>
   <label class="field">Situation<select id="pm-s"><option>En fonction</option><option>Intérim</option><option>Délégation spéciale</option><option>Vacant</option></select></label>
   <label class="field">Pièce justificative<select id="pm-p"><option>Procès-verbal d'installation du conseil</option><option>Arrêté de proclamation</option><option>Arrêté de délégation spéciale</option></select></label>
   <label class="field">Votre courriel (facultatif, pour le suivi)<input id="pm-e" type="email"></label>
   <button class="btn pri" type="button" id="pm-ok">Soumettre pour vérification</button>`,b=>{ b.querySelector('#pm-ok').onclick=()=>{ const n=b.querySelector('#pm-n').value.trim(); if(!n){toast('Indiquez le nom proposé');return;}
     const piece=b.querySelector('#pm-p').value, sit=b.querySelector('#pm-s').value;
     envoyerSignalement({type:'maire',collectivite:t.id,objet:`${t.n} · maire`,message:`${n} · ${sit} · pièce : ${piece}`,proposition:{nom:n,situation:sit,piece},courriel:b.querySelector('#pm-e').value.trim()||null},()=>{
       S.annProps=S.annProps.filter(x=>x.id!==t.id); S.annProps.push({id:t.id,nom:n,piece,date:new Date().toLocaleDateString('fr-FR')});
       toast('Proposition envoyée : statut « En vérification »'); render(); }); }; });
}

/* ----- indicateurs : catalogue et fiches descriptives (étude de faisabilité ONDDL 2014, ch. II § 2) */
const THEMES_IND={demographie:'Démographie',finances:'Finances locales',structure:'Structure du budget',gouvernance:'Gouvernance et transparence',services:'Services de base'};
const themeDe=c=>IND[c].st?'structure':IND[c].sv?'services':(IND[c].fiche?.th||({'IND-01':'demographie','IND-12':'services'}[c])||(['IND-09','IND-10','IND-11'].includes(c)?'gouvernance':'finances'));
const AGREG={sum:'Somme des collectivités',ratio:'Ratio recalculé sur les montants agrégés',weighted_mean:'Moyenne pondérée par la population',none:'Non agrégeable'};
const TYPES_IND={contexte:'Contexte',suivi:'Suivi',impact:'Impact'};
function couvertureInd(c){
  const avec=T.filter(t=>O[t.id]?.[c]&&Object.values(O[t.id][c]).some(x=>x.v!=null));
  const ans=[...new Set(avec.flatMap(t=>Object.keys(O[t.id][c]).filter(y=>O[t.id][c][y].v!=null)))].map(Number).sort();
  const parReg={}; avec.forEach(t=>{parReg[t.r]=(parReg[t.r]||0)+1;});
  return {n:avec.length,ans,parReg};
}
const champInd=(l,v)=>v?`<div class="stack" style="gap:2px"><span class="cap">${l}</span><span>${esc(v)}</span></div>`:'';
function ficheIndCorps(c){
  const d=IND[c], f=d.fiche||{}, cv=couvertureInd(c), champ=champInd;
  const regs=Object.entries(cv.parReg).sort((a,b)=>a[0].localeCompare(b[0],'fr'));
  return `
        ${f.q?`<p class="reading">${esc(f.q)}</p>`:''}
        <div class="grid g2">
          ${champ('Définition et calcul',d.def)}
          ${champ('Unité',d.u)}
          ${champ('Pourquoi l’Observatoire le suit',f.enj)}
          ${champ('Ce qui fait varier la valeur',f.fac)}
          ${champ('Grille de lecture',f.gr)}
          ${champ('Ce que ce chiffre ne dit pas',f.lim)}
          ${champ('Source visée',f.src)}
          ${champ('Périodicité',f.per)}
          ${champ('Au département, à la région',f.agg?AGREG[f.agg]||f.agg:null)}
          ${champ('Axe',f.axe?{decentralisation:'Décentralisation',developpement_local:'Développement local'}[f.axe]:null)}
        </div>
        <div class="stack" style="gap:4px"><span class="cap">Couverture publiée</span>${regs.length?`<span class="small">${regs.map(([r,n])=>`${esc(r)} : ${nb(n)}`).join(' · ')}</span>`:`<span class="small muted">${d.nc?'Collecte à organiser : aucune valeur n’est encore publiée.':'Aucune valeur publiée.'}</span>`}</div>
        ${d.map?`<div class="row"><button class="btn sm" type="button" data-mapind="${c}">${ic('map')}Voir sur la carte</button></div>`:''}`;
}
function ficheIndDialog(c){
  const d=IND[c]; if(!d) return;
  dialog(`${c} · ${d.n}`,`<div class="stack">${ficheIndCorps(c)}<div class="row"><button class="btn sm" type="button" id="fi-cat">${ic('doc')}Toutes les fiches indicateurs</button></div></div>`,b=>{
    const fermer=()=>$('#dlg').close();
    b.querySelector('#fi-cat').onclick=()=>{ fermer(); S.indTh='Tous'; S.indOpen=c; go('indicateurs'); };
    const m=b.querySelector('[data-mapind]'); if(m) m.onclick=()=>{ fermer(); S.mapInd=c; go('carte'); };
  });
}
function vIndicateurs(){
  const codes=ALL.filter(c=>S.indTh==='Tous'||themeDe(c)===S.indTh);
  const groupes=Object.keys(THEMES_IND).map(k=>[k,codes.filter(c=>themeDe(c)===k)]).filter(([,l])=>l.length);
  const fiche=c=>{ const d=IND[c], f=d.fiche||{}, cv=couvertureInd(c);
    return `<details class="card ind" id="ind-${c}" ${S.indOpen===c?'open':''}>
      <summary class="row" style="cursor:pointer;gap:12px">
        <span class="row" style="gap:10px"><span class="code">${c}</span><b>${esc(d.n)}</b>${f.type?`<span class="badge b-controlee">${TYPES_IND[f.type]||esc(f.type)}</span>`:''}</span>
        <span class="small muted" style="margin-left:auto">${d.nc?'Non collecté':cv.n?`${nb(cv.n)} collectivités · ${cv.ans.length>1?`${cv.ans[0]}–${cv.ans[cv.ans.length-1]}`:cv.ans[0]}`:'Aucune valeur publiée'}</span>
      </summary>
      <div class="stack" style="margin-top:14px">${ficheIndCorps(c)}</div>
    </details>`; };
  const nPub=ALL.filter(c=>couvertureInd(c).n).length;
  return `<div class="stack l">
    <div class="stack"><h1>Indicateurs</h1><p class="lead muted">Les ${ALL.length} indicateurs de l’Observatoire : ce qu’ils mesurent, comment ils sont calculés, d’où viennent les données et quelles collectivités sont couvertes.</p></div>
    <p class="reading">${nPub} indicateurs sur ${ALL.length} ont au moins une valeur publiée. Les autres sont décrits mais restent à collecter.</p>
    <div class="row"><label class="field">Thème<select id="ind-th"><option ${S.indTh==='Tous'?'selected':''}>Tous</option>${Object.entries(THEMES_IND).map(([k,l])=>`<option value="${k}" ${S.indTh===k?'selected':''}>${l}</option>`).join('')}</select></label></div>
    ${groupes.map(([k,l])=>`<section class="stack"><h2>${THEMES_IND[k]}</h2>${l.map(fiche).join('')}</section>`).join('')}
    <div class="notice explain">${ic('info')}<div><strong>Comment lire une fiche</strong>Chaque fiche suit le modèle recommandé par l’étude de faisabilité de l’ONDDL (ADL, 2014) : définition, enjeux, formule, source, périodicité, facteurs d’influence et grille de lecture. Une grille de lecture décrit des situations ; elle ne classe pas les collectivités.</div></div>
  </div>`;
}

/* ----- à propos et contact */
/* ============================================================= publications (backlog P2 n° 18) */
const estOnddl=d=>/ONDDL|ADL|MCTDAT/.test(d.p||'')&&['Rapport','Présentation','Analyse','Article'].includes(d.ty);
function pubsOnddl(){ const num=d=>{ const m=d.t.match(/th[ée]matique\s*(\d+)/i); return m?+m[1]:99; };
  return D.docs.filter(estOnddl).sort((a,b)=>num(a)-num(b)||(b.y||0)-(a.y||0)); }
function citation(d){ return `${d.p&&d.p!=='Non précisé'?d.p+', ':''}« ${d.t} »${d.y?', '+d.y:''}. Observatoire national de la décentralisation et du développement local${d.url?', '+location.origin+d.url:''}.`; }
function vPublications(){
  // Publications (refonte du 7 nov. 2026, dans l'esprit de l'accueil « portail ») : collection numérotée
  // des rapports thématiques avec leurs illustrations, liste des rapports de l'Observatoire,
  // grille des synthèses régionales, renvoi au catalogue. Filets et aplats, pas de cartes arrondies.
  const pubs=pubsOnddl(); const them=pubs.filter(d=>/th[ée]matique/i.test(d.t)); const autres=pubs.filter(d=>!them.includes(d));
  const syn=D.docs.filter(d=>d.ty==='Synthèse régionale').sort((a,b)=>a.z.localeCompare(b.z,'fr')||a.t.localeCompare(b.t,'fr'));
  const parZone={}; syn.forEach(d=>(parZone[d.z]=parZone[d.z]||[]).push(d));
  const nZones=Object.keys(parZone).length, nRes=D.docs.length+D.datasets.length;
  const taille=d=>esc((d.f||'').split(' · ').pop());
  const meta=(d,sansAn)=>[d.p&&d.p!=='Non précisé'?esc(d.p):'',sansAn?'':(d.y||''),d.z?esc(d.z):'',taille(d),d.pg?d.pg+' pages':''].filter(Boolean).join(' · ');
  const actions=d=>`<div class="pubx-act">${d.url?`<a class="btn sm pri" href="${esc(d.url)}" target="_blank" rel="noopener">${ic('dl')} Lire le PDF</a>`:'<span class="cap">Fichier non disponible</span>'}<button class="pubx-cite" type="button" data-cite="${esc(d.slug||d.t)}">${ic('copy')} Citer</button></div>`;
  const titre=d=>esc(d.t.replace(/^Rapport th[ée]matique\s*\d+\s*[–-]\s*/i,''));
  const nature=t=>/gouvernance/i.test(t)?'Gouvernance locale':/financ/i.test(t)?'Finances locales':'Synthèse';
  const ancres=[them.length&&['pubx-them','Rapports thématiques',them.length],autres.length&&['pubx-onddl','Rapports de l’Observatoire',autres.length],syn.length&&['pubx-ard','Synthèses régionales',syn.length]].filter(Boolean);
  return `<div class="acc pubx">
  <section class="acc-band pubx-tete"><div class="pubx-tete-in">
    <div class="stack">
      <p class="acc-sur">Ressources · Publications</p>
      <h1>Publications de l’Observatoire</h1>
      <p class="lead muted">Les analyses de l’ONDDL et les synthèses transmises par les agences régionales de développement. Chaque chiffre qu’elles commentent se retrouve, daté et sourcé, dans les fiches des collectivités.</p>
    </div>
    <nav class="pubx-sommaire" aria-label="Sommaire de la page"><p class="acc-lbl">Dans cette page</p>
      <ol>${ancres.map(([id,l,n])=>`<li><a href="#${id}"><span>${l}</span><b class="num">${n}</b></a></li>`).join('')}</ol>
    </nav>
  </div></section>

  ${them.length?`<section class="acc-sec" id="pubx-them" aria-labelledby="pubx-them-t">
    <div class="acc-titre"><h2 id="pubx-them-t">Rapports thématiques</h2><span class="muted small">Collection ONDDL · ${esc([...new Set(them.map(d=>d.z))].join(', '))}</span></div>
    <ol class="pubx-coll">${them.map(d=>{ const m=d.t.match(/th[ée]matique\s*(\d+)/i); const n=m?+m[1]:0;
      return `<li class="pubx-it c${(n-1+4)%4+1}">
        <div class="pubx-ill" aria-hidden="true">${illus(n)}</div>
        <div class="pubx-txt">
          <p class="acc-sur">${n?'Rapport n° '+n:'Rapport'}${d.th?' · '+esc(d.th):''}</p>
          <h3>${titre(d)}</h3>
          <p class="small muted">${meta(d)}</p>
          ${actions(d)}
        </div></li>`; }).join('')}</ol>
  </section>`:''}

  ${autres.length?`<section class="acc-sec" id="pubx-onddl" aria-labelledby="pubx-onddl-t">
    <div class="acc-titre"><h2 id="pubx-onddl-t">Rapports et présentations de l’Observatoire</h2></div>
    <ul class="pubx-liste">${autres.map(d=>`<li>
      <span class="pubx-an num">${d.y||'—'}</span>
      <div class="pubx-txt"><p class="acc-sur">${esc(d.ty)}${d.th?' · '+esc(d.th):''}</p><h3>${esc(d.t)}</h3><p class="small muted">${meta(d,true)}</p></div>
      ${actions(d)}</li>`).join('')}</ul>
  </section>`:''}

  ${syn.length?`<section class="acc-sec" id="pubx-ard" aria-labelledby="pubx-ard-t">
    <div class="acc-titre"><h2 id="pubx-ard-t">Synthèses régionales des ARD</h2><span class="muted small">${nRegTxt(nZones)} · fichiers sources</span></div>
    <p class="muted pubx-intro">Les fichiers tels que transmis par chaque agence régionale. Les valeurs publiées sur ce site en sont issues, après contrôle et validation par l’Observatoire.</p>
    <div class="pubx-ardg">${Object.entries(parZone).map(([z,l])=>`<div class="pubx-reg">
      <h3>${esc(z)}</h3><p class="cap">${esc(l[0].p)}</p>
      <ul>${l.map(d=>`<li>${d.url?`<a href="${esc(d.url)}" target="_blank" rel="noopener">${ic('doc')}<span>${nature(d.t)}</span></a>`:`<span>${ic('doc')}${nature(d.t)}</span>`}<span class="cap">${taille(d)}</span></li>`).join('')}</ul>
    </div>`).join('')}</div>
  </section>`:''}

  <section class="acc-contact acc-band"><div class="acc-contact-in">
    <div class="pubx-cat"><b class="num">${nb(nRes)}</b><div><h2>ressources dans le catalogue documentaire</h2><p>Études, rapports de partenaires et jeux de données, avec leur citation.</p></div></div>
    <a href="#" class="btn acc" data-go="documents">Ouvrir le catalogue</a>
  </div></section>
  </div>`;
}

function vAPropos(){
  const A=D.adl||{};
  const nFin=T.filter(t=>O[t.id]?.['IND-02']).length;
  return `<div class="stack l" style="max-width:860px">
    <div class="stack"><h1>À propos de l’Observatoire</h1>
      <p class="lead muted">L’Observatoire national de la décentralisation et du développement local (ONDDL) est porté par l’${esc(A.nom||'Agence de Développement Local')} (${esc(A.sigle||'ADL')}). Il rassemble, vérifie et publie les données des collectivités territoriales du Sénégal.</p></div>
    <section class="stack"><h2>Ce que fait l’Observatoire</h2>
      <div class="grid g3">
        <div class="card stack"><h3>Collecter</h3><p class="small">Les agences régionales de développement (ARD) transmettent leurs synthèses de finances locales et de gouvernance. La population vient de l’ANSD.</p></div>
        <div class="card stack"><h3>Vérifier</h3><p class="small">Chaque fichier passe des contrôles automatiques. Aucune donnée n’est publiée sans la validation de deux personnes différentes.</p></div>
        <div class="card stack"><h3>Publier</h3><p class="small">Les données validées alimentent ce site et vie-publique. Chaque chiffre porte son année, sa source et son statut.</p></div>
      </div>
      <p class="small muted">Aujourd’hui : ${nb(T.length)} collectivités au référentiel, ${nb(nFin)} avec des finances locales publiées, ${ALL.length} indicateurs décrits.</p>
    </section>
    <section class="stack"><h2>Trois règles</h2>
      <ul class="log"><li><b>Un chiffre = une année + une source.</b> La source de chaque valeur est citée et consultable.</li><li><b>L’absence se montre.</b> Une donnée manquante est affichée « Donnée absente », jamais 0.</li><li><b>On compare sans classer.</b> L’Observatoire décrit, il ne juge pas.</li></ul>
    </section>
    <section class="stack"><h2>Repères</h2>
      <ul class="log">
        <li><b>2014</b> · Étude de faisabilité de l’ONDDL au sein de l’ADL, avec un prototype et une phase pilote proposée en Casamance.</li>
        <li><b>2021</b> · Rapport général sur les processus et mécanismes de l’ONDDL ; rapports thématiques du Pôle Casamance.</li>
        <li><b>2026</b> · Nouvelle plateforme : circuit de validation, publication dans vie-publique, site public.</li>
      </ul>
    </section>
    <section class="stack"><h2>Contact</h2>
      <div class="card stack">
        <b>${esc(A.nom||'Agence de Développement Local')} (${esc(A.sigle||'ADL')})</b>
        ${A.adresse?`<span>${esc(A.adresse)}</span>`:''}
        ${A.telephone?`<span>Téléphone : ${esc(A.telephone)}</span>`:''}
        ${A.courriel?`<span>Courriel : <a href="mailto:${esc(A.courriel)}">${esc(A.courriel)}</a></span>`:''}
        ${A.site?`<span><a href="${esc(A.site)}" target="_blank" rel="noopener">${esc(A.site.replace(/^https?:\/\//,''))}</a></span>`:''}
      </div>
      <p class="small">Une erreur sur une donnée ? Utilisez le bouton « Signaler une erreur » de la fiche concernée : le signalement est rattaché à la donnée et pris en charge sous 5 jours ouvrés.</p>
    </section>
    <section class="stack"><h2>Réutiliser les données</h2>
      <p class="small">Les jeux de données et leur citation sont sur la page <button type="button" data-go="documents" style="background:none;border:0;padding:0;color:var(--brand);font-weight:600;cursor:pointer;text-decoration:underline">Documents et données</button>. Citation : <span class="mono">ONDDL, données version ${D.meta.version}.</span></p>
    </section>
  </div>`;
}

const VUES={home:vHome,territoires:vTerritoires,fiche:vFiche,carte:vCarte,finances:vFinances,comparer:vComparer,annuaire:vAnnuaire,documents:vDocuments,indicateurs:vIndicateurs,apropos:vAPropos,publications:vPublications};
return {S,D,T,O,TI,IND,ST,ORDER,YREF,REGIONS,regCommunes,PILOTES,latest,coverage,hasData,vue:(v)=>(VUES[v]||vHome)(),bind,toast,dialog,ic,esc,nb,fcfa,pct,badge};
}
