// Sélecteur de charte du POC V1 (js2.js) : palettes, polices et calcul des tokens CSS clair / sombre.
// Les choix réécrivent les tokens de :root, donc tout le site (cartes, graphiques, gestion) suit.
export const PALETTES=[
 // groupe, id, nom, note, brand, accent (texte/liens), teal (remplissage données), chrome, cat[4], seq[5] clair→foncé
 {g:'Charte actuelle',id:'onddl',n:'ONDDL validée',d:'Charte du 8 oct. 2026 : bleu nuit et sarcelle',brand:'#0e214c',accent:'#255860',teal:'#3d8c8c',cat:['#3d8c8c','#0e214c','#a84d18','#7a6a2e'],seq:['#e3f2f1','#b5dcd9','#7dbdb9','#3f908d','#1f5f62'],base:true},
 {g:'Pistes étudiées',id:'terre',n:'Terre et savane',d:'Vert baobab, ocre et latérite',brand:'#24342a',accent:'#8e3c24',teal:'#c27c22',cat:['#c27c22','#24342a','#a3472c','#6b8f5e'],seq:['#f6ecd9','#ebcf9a','#d9a653','#b07a22','#6e4a12']},
 {g:'Pistes étudiées',id:'atlantique',n:'Atlantique',d:'Bleu océan, lagune et sable doré',brand:'#0a2a3f',accent:'#16656f',teal:'#1d7a86',cat:['#1d7a86','#0a2a3f','#c9a055','#6a8ca8'],seq:['#e3eef2','#b3d2dd','#6fa8bb','#2f7590','#0f4a63']},
 {g:'Pistes étudiées',id:'themes',n:'Une couleur par thème',d:'Anthracite, et une couleur forte par axe',brand:'#1e2228',accent:'#2f5bd3',teal:'#13956f',cat:['#e2a400','#2f5bd3','#13956f','#c4501a'],seq:['#eef2fb','#c5d2f3','#8ea7e6','#4f74d6','#23409a']},
 {g:'Pistes étudiées',id:'portail',n:'Portail indigo et ocre',d:'Structure portail de données (piste D)',brand:'#2b2d6e',accent:'#7f5310',teal:'#c98a16',cat:['#c98a16','#2b2d6e','#6e7bc4','#8a3a22'],seq:['#ecedf7','#c4c6e8','#8e92cf','#5357a8','#2b2d6e']},
 {g:'Nouvelles palettes',id:'baobab',n:'Baobab et mil',d:'Vert profond, mil doré, écorce',brand:'#1f4d3a',accent:'#7a5d16',teal:'#4f8a5b',cat:['#4f8a5b','#1f4d3a','#c08a2e','#7a4e2d'],seq:['#e8f2ea','#bfdcc5','#86bc93','#4f8a5b','#1f4d3a']},
 {g:'Nouvelles palettes',id:'bissap',n:'Bissap',d:'Pourpre d’hibiscus, vert menthe',brand:'#5a1e3a',accent:'#9c3a2f',teal:'#2e7d6e',cat:['#b8475a','#5a1e3a','#2e7d6e','#c99a3b'],seq:['#f8e9ee','#ebbfcd','#d48aa2','#a84d6e','#5a1e3a']},
 {g:'Nouvelles palettes',id:'indigo',n:'Indigo textile',d:'Bleu de teinture indigo, cuivre',brand:'#1b2a6b',accent:'#2f5fa8',teal:'#3f6fb5',cat:['#3f6fb5','#1b2a6b','#b5651d','#7c8fc9'],seq:['#e8edf8','#bfcdec','#8aa4db','#4f72bf','#1b2a6b']},
 {g:'Nouvelles palettes',id:'sahel',n:'Sahel',d:'Brun latérite et bleu du ciel',brand:'#5c3a1e',accent:'#2f6e93',teal:'#3a7ca5',cat:['#3a7ca5','#5c3a1e','#c98b3c','#8ba66b'],seq:['#f7eedf','#ead3ae','#d4ac72','#a97b3f','#5c3a1e']},
 {g:'Nouvelles palettes',id:'casamance',n:'Fleuve Casamance',d:'Vert mangrove et or',brand:'#0f3d3e',accent:'#23715a',teal:'#2f8f6b',cat:['#2f8f6b','#0f3d3e','#d4a72c','#5fa3b3'],seq:['#e4f2ec','#b7dccb','#7dbea2','#3f9473','#145741']},
 {g:'Nouvelles palettes',id:'ardoise',n:'Ardoise',d:'Gris-bleu sobre, accent terre',brand:'#2b3440',accent:'#3f5c82',teal:'#4c6a92',cat:['#4c6a92','#2b3440','#a36a3b','#8a9a5b'],seq:['#edf0f4','#ccd4df','#a0aec2','#6a7e9a','#3a4b63']},
 {g:'Inspirées de sites gouvernementaux',id:'canada',n:'Inspirée Canada.ca',d:'Ardoise fédérale, bleu lien, rouge',brand:'#26374a',accent:'#284162',teal:'#2b4380',chrome:'#26374a',cat:['#2b4380','#26374a','#af3c43','#6c8ead'],seq:['#eaeef4','#c6d1e1','#93a8c6','#5c7ba6','#2b4380']},
 {g:'Inspirées de sites gouvernementaux',id:'uswds',n:'Inspirée USWDS (États-Unis)',d:'Bleu marine, bleu vif, cyan',brand:'#1a4480',accent:'#005ea2',teal:'#0076d6',chrome:'#162e51',cat:['#0076d6','#1a4480','#d54309','#00a398'],seq:['#e1f3f8','#97d4ea','#28a0cb','#0076d6','#1a4480']},
 {g:'Inspirées de sites gouvernementaux',id:'dsfr',n:'Inspirée gouv.fr (DSFR)',d:'Bleu France et rouge Marianne',brand:'#000091',accent:'#000091',teal:'#6a6af4',chrome:'#000091',cat:['#6a6af4','#000091','#e1000f','#009081'],seq:['#ececfe','#cacafb','#9a9aff','#6a6af4','#000091']}
];
export const FONTS=[
 {g:'Polices de sites gouvernementaux',id:'public',n:'Public Sans',d:'USWDS, gouvernement des États-Unis · police actuelle',body:'"Public Sans"',head:null,q:'Public+Sans:wght@400;500;600;700;800',base:true},
 {g:'Polices de sites gouvernementaux',id:'source',n:'Source Sans 3',d:'USWDS, États-Unis',body:'"Source Sans 3"',head:null,q:'Source+Sans+3:wght@400;500;600;700;800'},
 {g:'Polices de sites gouvernementaux',id:'merri',n:'Merriweather + Source Sans 3',d:'USWDS, version éditoriale (titres à empattement)',body:'"Source Sans 3"',head:'Merriweather',q:'Source+Sans+3:wght@400;500;600;700;800&family=Merriweather:wght@700;900'},
 {g:'Polices de sites gouvernementaux',id:'canada',n:'Noto Sans + Lato',d:'Canada.ca : titres Noto Sans, texte Lato',body:'Lato',head:'"Noto Sans"',q:'Lato:wght@400;700;900&family=Noto+Sans:wght@500;600;700'},
 {g:'Polices de sites gouvernementaux',id:'quebec',n:'Open Sans',d:'Québec.ca',body:'"Open Sans"',head:null,q:'Open+Sans:wght@400;500;600;700;800'},
 {g:'Polices de sites gouvernementaux',id:'dsfr',n:'Spectral + Arial',d:'Inspirée gouv.fr. Marianne est réservée à l’État français : Arial est sa police de repli officielle',body:'Arial,Helvetica',head:'Spectral',q:'Spectral:wght@600;700;800'},
 {g:'Polices des pistes ONDDL',id:'bricolage',n:'Bricolage Grotesque + Source Sans 3',d:'Piste A · Terre et savane',body:'"Source Sans 3"',head:'"Bricolage Grotesque"',q:'Source+Sans+3:wght@400;500;600;700&family=Bricolage+Grotesque:opsz,wght@12..96,600;12..96,700;12..96,800'},
 {g:'Polices des pistes ONDDL',id:'archivo',n:'Archivo + IBM Plex Sans',d:'Pistes B et D · Atlantique, Portail',body:'"IBM Plex Sans"',head:'Archivo',q:'IBM+Plex+Sans:wght@400;500;600;700&family=Archivo:wght@600;700;800'},
 {g:'Polices des pistes ONDDL',id:'sora',n:'Sora + Public Sans',d:'Piste C · Une couleur par thème',body:'"Public Sans"',head:'Sora',q:'Public+Sans:wght@400;500;600;700&family=Sora:wght@600;700'},
 {g:'Lisibilité et langues nationales',id:'noto',n:'Noto Sans',d:'Couvre les lettres du wolof, du pulaar et du sérère (ŋ, ñ, ɓ, ɗ, ƴ)',body:'"Noto Sans"',head:null,q:'Noto+Sans:wght@400;500;600;700;800'},
 {g:'Lisibilité et langues nationales',id:'atkinson',n:'Atkinson Hyperlegible',d:'Conçue pour les personnes malvoyantes',body:'"Atkinson Hyperlegible"',head:null,q:'Atkinson+Hyperlegible:wght@400;700'}
];
export const CHARTE_CLE='onddl-charte', CHARTE_REPLI='"Segoe UI",system-ui,sans-serif';


/* --- couleurs */
const hex2=h=>[1,3,5].map(i=>parseInt(h.slice(i,i+2),16));
const mix=(a,b,t)=>{const A=hex2(a),B=hex2(b);return '#'+A.map((v,i)=>Math.round(v+(B[i]-v)*t).toString(16).padStart(2,'0')).join('');};
const W='#ffffff',K='#0a0d14';
export function tokensCharte(p){
  const chrome=p.chrome||p.brand;
  const L={
    '--brand':p.brand,'--brand-strong':mix(p.brand,'#000000',.3),'--brand-soft':mix(p.brand,W,.88),'--on-brand':'#ffffff',
    '--accent':p.accent,'--accent-soft':mix(p.teal,W,.86),'--teal':p.teal,
    '--surface-100':mix(p.brand,'#f2f3f5',.94),'--surface-200':mix(p.brand,'#e8eaee',.9),
    '--ink':mix(p.brand,'#0b0f17',.6),'--chrome':chrome,'--on-chrome':'#ffffff'
  };
  p.cat.forEach((c,i)=>L['--cat-'+(i+1)]=c);
  p.seq.forEach((c,i)=>L['--seq-'+(i+1)]=c);
  const D={
    '--surface-000':mix(p.brand,K,.8),'--surface-100':mix(p.brand,K,.88),'--surface-200':mix(p.brand,K,.72),
    '--line':mix(p.brand,K,.6),'--brand':mix(p.brand,W,.62),'--brand-strong':mix(p.brand,W,.78),
    '--brand-soft':mix(p.brand,K,.62),'--on-brand':mix(p.brand,K,.7),
    '--accent':mix(p.accent,W,.5),'--accent-soft':mix(p.teal,K,.75),'--teal':mix(p.teal,W,.3),
    '--chrome':mix(chrome,K,.72),'--on-chrome':'#eef1f6'
  };
  p.cat.forEach((c,i)=>D['--cat-'+(i+1)]=mix(c,W,.32));
  const top=p.seq[4];
  [.62,.42,.22,.02,0].forEach((t,i)=>D['--seq-'+(i+1)]=i<4?mix(top,K,t):mix(p.seq[2],W,.25));
  D['--seq-4']=mix(top,W,.25);
  const css=o=>Object.entries(o).map(([k,v])=>k+':'+v).join(';');
  return ':root{'+css(L)+'}'+
    '@media (prefers-color-scheme:dark){:root:not([data-theme="light"]){'+css(D)+';color-scheme:dark}}'+
    ':root[data-theme="dark"]{'+css(D)+';color-scheme:dark}';
}

