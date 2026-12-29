export const panelNames={none:'No mostrar',lyrics:'Control de letras',sync:'Sincronización',style:'Estilo de letras',audio:'Música y volumen',sources:'Comparador de fuentes'};
export type AdminPanel=keyof typeof panelNames;
export type AdminLayout={panels:[AdminPanel,AdminPanel];direction:'auto'|'columns'|'rows';width:number;split:number};
export const layoutKey='singup-admin-workspace-v1';
export const defaultLayout:AdminLayout={panels:['lyrics','sync'],direction:'auto',width:700,split:.64};
export const layoutPresets:{name:string;panels:AdminLayout['panels']}[]=[
  {name:'Completo',panels:['lyrics','sync']},
  {name:'Sólo cola y reproductor',panels:['none','none']},
  {name:'Letras en otro monitor',panels:['sync','audio']},
  {name:'Diseño y música',panels:['style','audio']},
  {name:'Comparar y sincronizar',panels:['sources','sync']},
];
export function parseAdminLayout(value:unknown):AdminLayout{
  if(!value||typeof value!=='object')return {...defaultLayout,panels:[...defaultLayout.panels]};
  const candidate=value as Partial<AdminLayout>;
  const panels=Array.isArray(candidate.panels)&&candidate.panels.length===2?candidate.panels.map(panel=>typeof panel==='string'&&Object.hasOwn(panelNames,panel)?panel:'none') as AdminLayout['panels']:[...defaultLayout.panels] as AdminLayout['panels'];
  if(panels[0]!=='none'&&panels[0]===panels[1])panels[1]='none';
  return {panels,direction:['auto','columns','rows'].includes(candidate.direction||'')?candidate.direction!:'auto',width:typeof candidate.width==='number'&&Number.isFinite(candidate.width)?Math.round(Math.max(280,Math.min(1200,candidate.width))):defaultLayout.width,split:typeof candidate.split==='number'&&Number.isFinite(candidate.split)?Math.max(.25,Math.min(.8,candidate.split)):defaultLayout.split};
}
