export function standings(teams,matches,settings={}) {
 const win=Number(settings.points_win??3),draw=Number(settings.points_draw??1),loss=Number(settings.points_loss??0);
 return teams.map(t=>{let p=0,w=0,d=0,l=0,gf=0,ga=0;
  for(const m of matches){if(m.stage!=='group'||m.status!=='completed'||![m.home,m.away].includes(t.id))continue;
   const a=m.home===t.id?m.hs:m.as,b=m.home===t.id?m.as:m.hs;
   if(!Number.isInteger(a)||!Number.isInteger(b))continue;
   p++;gf+=a;ga+=b;if(a>b)w++;else if(a===b)d++;else l++;
  }
  return {...t,p,w,d,l,gf,ga,gd:gf-ga,pts:w*win+d*draw+l*loss};
 }).sort((a,b)=>b.pts-a.pts||b.gd-a.gd||b.gf-a.gf||a.id.localeCompare(b.id));
}
export function winner(m){return m.hs>m.as?m.home:m.as>m.hs?m.away:m.penaltyWinner;}
export function qualificationTied(rows){return [0,1].some(i=>rows[i+1]&&['pts','gd','gf'].every(k=>rows[i][k]===rows[i+1][k]));}
