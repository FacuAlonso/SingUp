import type {ReactNode} from 'react';

const paths:Record<string,ReactNode>={
  play:<path d="m9 5 11 7-11 7Z"/>,pause:<><path d="M8 5v14M16 5v14"/></>,
  skip:<><path d="m5 5 11 7-11 7ZM19 5v14"/></>,
  timer:<><circle cx="12" cy="14" r="8"/><path d="M9 2h6M12 6V2m0 12 3-3"/></>,
  queue:<><path d="M4 5h16M4 10h16M4 15h9M4 20h9m4-5 4 3-4 3Z"/></>,
  history:<><path d="M3 5v5h5"/><path d="M3.5 10a9 9 0 1 1 1 8M12 7v5l4 2"/></>,
  settings:<><path d="m10 3-1 3-3 1-3-1-1 4 2 2-1 3 3 3 3-1 2 3 4-1 1-3 3-1 1-4-2-2 1-3-3-3-3 1-2-2Z"/><circle cx="11.5" cy="11.5" r="3"/></>,
  activity:<path d="M3 12h4l3-8 4 16 3-8h4"/>,
  screen:<><rect x="3" y="4" width="18" height="13" rx="2"/><path d="M8 21h8m-4-4v4"/></>,
  music:<><path d="M9 17V5l11-2v12M9 8l11-2"/><ellipse cx="6" cy="18" rx="3" ry="2"/><ellipse cx="17" cy="16" rx="3" ry="2"/></>,
  source:<><path d="M6 3h9l4 4v14H6ZM14 3v5h5M9 12h7M9 16h5"/></>,
  palette:<><path d="M12 3a9 9 0 1 0 0 18h1a2 2 0 0 0 1.5-3.3 1.5 1.5 0 0 1 1.1-2.5H18a3 3 0 0 0 3-3A9 9 0 0 0 12 3Z"/><circle cx="7" cy="11" r=".8"/><circle cx="10" cy="7" r=".8"/><circle cx="15" cy="7" r=".8"/><circle cx="18" cy="11" r=".8"/></>,
  refresh:<><path d="M20 4v6h-6M4 20v-6h6"/><path d="M5 8a8 8 0 0 1 13-3l2 3M4 16l2 3a8 8 0 0 0 13-3"/></>,
  remove:<path d="m6 6 12 12M18 6 6 18"/>,
  logout:<><path d="M9 4H4v16h5M10 12h11m-4-4 4 4-4 4"/></>,
  external:<><path d="M14 3h7v7m0-7L10 14M10 5H4v15h15v-6"/></>,
  search:<><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/></>,
  user:<><circle cx="12" cy="8" r="4"/><path d="M4 21v-2a8 8 0 0 1 16 0v2"/></>,
  volume:<><path d="m11 4-6 5H2v6h3l6 5ZM15 8a6 6 0 0 1 0 8m3-11a10 10 0 0 1 0 14"/></>,
  check:<path d="m5 12 4 4L20 5"/>,
  eye:<><path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/><path d="m3 3 18 18"/></>,
  eyeOpen:<><path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/></>,
  home:<><path d="m3 10 9-7 9 7v11H3ZM9 21v-8h6v8"/></>,
};
export function AdminIcon({name,size=18}:{name:string;size?:number}){
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[name]||paths.music}</svg>;
}
