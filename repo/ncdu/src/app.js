const { version } = require("react");

const{setLogs,mods,dirTree,vars,lib:{parsePath},args,keyboardInputBuffer,signal,logs:initialLogs}=mbshBridge;
if(typeof setLogs!=="function"){
  mbshBridge.console.log("\\Redncdu: this shell does not pass setLogs to scripts\\End");
  return;
}
const pkgInfo=await fetch("https://raw.githubusercontent.com/Beansite-Dev/bpkg/repo/ncdu/src/pkg.json")
  .then(resolve=>resolve.json());
version = pkgInfo.version;
versionNum=(ver)=>ver.join(".");
const sleep=(timeoutMs)=>new Promise(r=>setTimeout(r,timeoutMs));
const getMsg=(str)=>str instanceof Error?str.message:String(str);
const clamp=(n,a,b)=>Math.min(Math.max(n,a),b);
const varValue=(name)=>Array.isArray(vars)?vars.find(value=>value?.name===name)?.value:vars?.[name];
const parseSize=(size)=>{
  if(typeof size==="number")return Number.isFinite(size)&&size>=0?size:null;
  const m=String(size??"").trim().match(/^([\d.]+)\s*([kmgt]?)(?:i?b)?$/i);
  if(!m)return null;
  const n=Number(m[1]);
  if(!Number.isFinite(n)||n<0)return null;
  return n*({"":1,k:1024,m:1024**2,g:1024**3,t:1024**4}[(m[2]||"").toLowerCase()]??1);
};
const maxStorage=parseSize(varValue("maxStorage"))??500*1024*1024;
if(!Object.hasOwn(vars,"screenX")||!Object.hasOwn(vars,"screenY")){
  setLogs(log=>[...log,{t:"nl"},{t:"l",m:"ncdu: couldn't get screen dimensions",clr:"Red"},{t:"nl"}]);
  return;
}
const cols=Math.max(24,Number(vars.screenX)||80);
const rows=Math.max(8,Number(vars.screenY)||24);
const bodyRows=rows-3;
const barW=Math.max(4,Math.min(12,cols-34));
const units=["B","KiB","MiB","GiB","TiB"];
const fmtSize=(bytes)=>{
  let scaledSize=Math.max(0,bytes),unitIndex=0;
  while(scaledSize>=1024&&unitIndex<units.length-1){scaledSize/=1024;unitIndex++;}
  return unitIndex===0?`${Math.round(scaledSize)} B`:`${scaledSize>=100?scaledSize.toFixed(0):scaledSize>=10?scaledSize.toFixed(1):scaledSize.toFixed(2)} ${units[unitIndex]}`;
};
const trunc=(text,maxLength)=>text.length<=maxLength?text:maxLength<=3?text.slice(0,maxLength):text.slice(0,maxLength-3)+"...";
const enc=new TextEncoder();
const dataSize=(data)=>{
  if(data instanceof Blob)return data.size;
  if(typeof data==="string")return enc.encode(data).length;
  return data==null?0:enc.encode(String(data)).length;
};
const sizeOf=(entry)=>
  entry.metadata.typeof.directory
    ?Object.values(entry.data??{}).reduce((total,child)=>total+sizeOf(child),0)
    :dataSize(entry.data);
const labelOf=(entry)=>{
  if(entry.metadata.typeof.directory)return entry.name;
  const type=entry.type??"";
  return type?`${entry.name}.${type}`:entry.name;
};
const base=[...initialLogs];
const handleBase=[{t:"nl"}];
const draw=(screen)=>setLogs([...base,...screen.flatMap((segs,i)=>[
  ...segs.map(s=>({t:"l",...s})),
  ...(i<screen.length-1?[{t:"nl"}]:[]),
]),...handleBase]);
const cwd=(()=>{try{return mods.getNamesFromUuids([...(dirTree??[])]);}catch{return[];}})();
let path=[],entries=[],list=[],dirTotal=0,used=0,cursor=0,top=0,message="",quit=false;
const history=[];
try{
  path=args[1]?parsePath(args[1],cwd):[...cwd];
  mods.getDirectoryContents(mods.getUuidsFromDirectoryNames(path));
}catch(e){
  setLogs(log=>[...log,{t:"nl"},{t:"l",m:`ncdu: ${getMsg(e)}`,clr:"Red"},{t:"nl"}]);
  return;
}
const pathLabel=()=>"/"+path.join("/");
const load=()=>{
  const dir=mods.getDirectoryContents(mods.getUuidsFromDirectoryNames(path));
  entries=Object.values(dir.data).map(entry=>({e: entry,
    dir:!!entry.metadata.typeof.directory,
    name:labelOf(entry),
    size:sizeOf(entry),
  })).sort((entryA,entryB)=>entryB.size-entryA.size||entryA.name.localeCompare(entryB.name));
  dirTotal=entries.reduce((a,x)=>a+x.size,0);
  used=sizeOf(mods.getFileSystem());
  list=path.length?[{parent:true,name:"../",dir:true,size:0},...entries]:[...entries];
  cursor=clamp(cursor,0,Math.max(0,list.length-1));
};
const goParent=()=>{
  if(!path.length){message="already at root";return;}
  path=path.slice(0,-1);
  cursor=history.pop()??0;
  top=0;
  message="";
  load();
};
const enter=()=>{
  const cur=list[cursor];
  if(!cur)return;
  if(cur.parent){message="";goParent();return;}
  if(!cur.dir){message=`${cur.name} is not a directory`;return;}
  history.push(cursor);
  path=[...path,cur.e.name];
  cursor=0;
  top=0;
  message="";
  load();
};
const handle=(key)=>{
  if(key==="Ctrl+x"||key==="Escape"||key==="q"){quit=true;return;}
  if(key==="ArrowUp"||key==="k"){
    if(cursor>0){cursor--;message="";}
    return;
  }
  if(key==="ArrowDown"||key==="j"){
    if(cursor<list.length-1){cursor++;message="";}
    return;
  }
  if(key==="PageUp"){cursor=Math.max(0,cursor-bodyRows);message="";return;}
  if(key==="PageDown"){cursor=Math.min(Math.max(0,list.length-1),cursor+bodyRows);message="";return;}
  if(key==="Home"){cursor=0;message="";return;}
  if(key==="End"){cursor=Math.max(0,list.length-1);message="";return;}
  if(key==="Enter"||key==="ArrowRight"||key==="l"){message="";enter();return;}
  if(key==="ArrowLeft"||key==="Backspace"||key==="h"){message="";goParent();return;}
  if(key==="r"){message="";load();return;}
};
const bar=(text,clr,bg)=>[{m:text.slice(0,cols).padEnd(cols),clr,bg}];
const header=()=>bar(`ncdu ${versionNum(version)}   ${pathLabel()}`,"BrightWhite","#009080");
const footer=()=>bar(message||"Arrows move   Enter open   Backspace up   r refresh   Ctrl+X exit","White","#009080");
const status=()=>{
  const pct=maxStorage>0?Math.round((used/maxStorage)*100):100;
  return bar(`storage ${fmtSize(used)} / ${fmtSize(maxStorage)} (${pct}%)   dir ${fmtSize(dirTotal)}   ${entries.length} item${entries.length===1?"":"s"}`,pct>100?"BrightRed":"BrightWhite","#009080");
};
const bodyLine=(entry,selected,pctBase)=>{
  const share=pctBase>0?entry.size/pctBase:0;
  const filled=Math.min(barW,Math.round(share*barW));
  const pct=Math.floor(share*100);
  const head=`${fmtSize(entry.size).padStart(9)} [`;
  const barText=`${"#".repeat(filled)}${"-".repeat(barW-filled)}`;
  const tail=`] ${String(pct).padStart(3)}% `;
  const room=Math.max(1,cols-head.length-barText.length-tail.length);
  const name=trunc(entry.name,room);
  const sel=selected?{clr:"Black",bg:"White"}:{};
  const segs=[
    {m:head,...sel},
    {m:barText,...(selected?sel:{clr:"Green",bold:true})},
    {m:tail,...sel},
    {m:name,...(selected?sel:entry.dir?{clr:"Cyan",bold:true}:{})},
  ];
  const len=head.length+barText.length+tail.length+name.length;
  if(selected&&len<cols)segs.push({m:" ".repeat(cols-len),...sel});
  return segs;
};
const parentLine=(selected)=>{
  const offset=" ".repeat(11+barW+7);
  const sel=selected?{clr:"Black",bg:"White"}:{};
  const segs=[
    {m:offset,...sel},
    {m:"../",...(selected?sel:{clr:"Cyan",bold:true})},
  ];
  const len=offset.length+3;
  if(selected&&len<cols)segs.push({m:" ".repeat(cols-len),...sel});
  return segs;
};
const render=()=>{
  if(cursor<top)top=cursor;
  if(cursor>=top+bodyRows)top=cursor-bodyRows+1;
  top=clamp(top,0,Math.max(0,list.length-bodyRows));
  const body=[];
  for(let screenRow=0;screenRow<bodyRows;screenRow++){
    const listIndex=top+screenRow;
    if(listIndex<list.length)body.push(list[listIndex].parent?parentLine(listIndex===cursor):bodyLine(list[listIndex],listIndex===cursor,dirTotal));
    else body.push([{m:screenRow===0&&!list.length?"(empty)":"",clr:"Gray"}]);
  }
  draw([header(),...body,footer(),status()]);
};
load();
render();
let nextKeyIndex=keyboardInputBuffer.getValue().length;
while(!quit&&!signal.aborted){
  await sleep(50);
  const keys=keyboardInputBuffer.getValue();
  if(keys.length<=nextKeyIndex)continue;
  for(;nextKeyIndex<keys.length;nextKeyIndex++)handle(keys[nextKeyIndex]);
  if(quit||signal.aborted)break;
  render();
}
if(signal.aborted)setLogs([...base,...handleBase]);
else setLogs([...base,{t:"nl"},{t:"l",m:`ncdu: closed ${pathLabel()}`,clr:"Gray"},{t:"nl"}]);
