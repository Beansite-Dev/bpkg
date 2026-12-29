const{setLogs,mods,dirTree,vars,lib:{parsePath},args,keyboardInputBuffer,signal,logs:initialLogs}=mbshBridge;
//nano redraws the whole screen, so it needs the live log setter (like bpkg checks)
if(typeof setLogs!=="function"){
  mbshBridge.console.log("\\Rednano: this shell does not pass setLogs to scripts\\End");
  return;
}
const sleep=(ms)=>new Promise(r=>setTimeout(r,ms));
const msg=(e)=>e instanceof Error?e.message:String(e);
const splitName=(n)=>{
  const d=n.lastIndexOf(".");
  return d>0?{name:n.slice(0,d),type:n.slice(d+1)}:{name:n,type:""};
};
const findId=(dir,n)=>{
  const{name,type}=splitName(n);
  const hit=Object.entries(mods.getDirectoryContents(dir).data)
    .find(([,v])=>!v.metadata.typeof.directory&&v.name===name&&(v.type??"")===type);
  return hit?.[0];
};
if(!Object.hasOwn(vars,"screenX")||!Object.hasOwn(vars,"screenY")){
  setLogs(x=>[...x,{t:"nl"},{t:"l",m:"nano: couldn't get screen dimensions",clr:"Red"},{t:"nl"}]);
  return;
}
const cols=Math.max(20,Number(vars.screenX)||80);
const rows=Math.max(6,Number(vars.screenY)||24);
const editRows=rows-3;
const base=[...initialLogs];
const handleBase=[{t:"nl"}];
const draw=(screen)=>setLogs([...base,...screen.flatMap((segs,i)=>[
  ...segs.map(s=>({t:"l",...s})),
  ...(i<screen.length-1?[{t:"nl"}]:[]),
]),...handleBase]);
const fileArg=args[1];
if(!fileArg){
  setLogs(x=>[...x,{t:"nl"},{t:"l",m:"Usage: nano <file>",clr:"Red"},{t:"nl"}]);
  return;
}
const cwd=(()=>{try{return mods.getNamesFromUuids([...(dirTree??[])]);}catch{return[];}})();
let path=[],
  dirUuids=[],
  lines=[""],
  cx=0,cy=0,top=0,left=0,
  dirty=false,quit=false,discard=false,
  message="";
try{
  path=parsePath(fileArg,cwd);
  dirUuids=path.length?mods.getUuidsFromDirectoryNames(path.slice(0,-1)):[];
  const name=path[path.length-1]??"",
    id=findId(dirUuids,name);
  if(id){
    const raw=mods.getFilesystemObjectInfo(dirUuids,id).data,
      text=typeof raw==="string"?raw:(raw instanceof Blob?await raw.text():"");
    lines=text.length?text.replace(/\r\n?/g,"\n").split("\n"):[""];
  }
}catch(e){
  setLogs(x=>[...x,{t:"nl"},{t:"l",m:`nano: ${msg(e)}`,clr:"Red"},{t:"nl"}]);
  return;
}
const fileName=path[path.length-1]??"[No Name]";
const save=()=>{
  try{
    const data=lines.join("\n"),
      now=new Date(),
     {name,type}=splitName(fileName),
      id=findId(dirUuids,fileName);
    if(id){
      const old=mods.getFilesystemObjectInfo(dirUuids,id).metadata;
      mods.modifyFilesystemObjectAttributes(dirUuids,id,{data,metadata:{...old,date:{...old.date,modified:now,accessed:now}}});
    }else{
      mods.createFile(dirUuids,{name,type,data,metadata:{
        access:{read:{administrators:true,users:true,guests:true},write:{administrators:true,users:false,guests:false}},
        date:{created:now,modified:now,accessed:now},
        originalCreator:"administrator",
        typeof:{system:false,directory:false,executable:false},
      }});
    }
    dirty=false;
    message=`saved ${lines.length} line${lines.length===1?"":"s"} to ${fileName}`;
  }catch(e){
    message=`save failed: ${msg(e)}`;
  }
};
const insert=(s)=>{
  const line=lines[cy];
  lines[cy]=line.slice(0,cx)+s+line.slice(cx);
  cx+=s.length;
  dirty=true;
};
const backspace=()=>{
  if(cx>0){
    const line=lines[cy];
    lines[cy]=line.slice(0,cx-1)+line.slice(cx);
    cx--;
    dirty=true;
  }else if(cy>0){
    cx=lines[cy-1].length;
    lines[cy-1]=lines[cy-1]+lines[cy];
    lines.splice(cy,1);
    cy--;
    dirty=true;
  }
};
const del=()=>{
  const line=lines[cy];
  if(cx<line.length){
    lines[cy]=line.slice(0,cx)+line.slice(cx+1);
    dirty=true;
  }else if(cy<lines.length-1){
    lines[cy]=line+lines[cy+1];
    lines.splice(cy+1,1);
    dirty=true;
  }
};
const newline=()=>{
  const line=lines[cy];
  lines[cy]=line.slice(0,cx);
  lines.splice(cy+1,0,line.slice(cx));
  cy++;
  cx=0;
  dirty=true;
};
const handle=(key)=>{
  message="";
  if(key==="Escape"){
    if(dirty&&!discard){
      discard=true;
      message="unsaved changes - Esc again to discard, F2 to save";
    }else quit=true;
    return;
  }
  if(key==="F2"){save();return;}
  if(key==="ArrowLeft"){cx>0?cx--:cy>0&&(cy--,cx=lines[cy].length);return;}
  if(key==="ArrowRight"){cx<lines[cy].length?cx++:cy<lines.length-1&&(cy++,cx=0);return;}
  if(key==="ArrowUp"){cy>0&&(cy--,cx=Math.min(cx,lines[cy].length));return;}
  if(key==="ArrowDown"){cy<lines.length-1&&(cy++,cx=Math.min(cx,lines[cy].length));return;}
  if(key==="Home"){cx=0;return;}
  if(key==="End"){cx=lines[cy].length;return;}
  if(key==="Backspace"){backspace();return;}
  if(key==="Delete"){del();return;}
  if(key==="Enter"){newline();return;}
  if(key==="Tab"){insert("  ");return;}
  if(key.length===1)insert(key);
};
const segmentsFor=(line,lineIndex)=>{
  const view=line.slice(left,left+cols);
  if(lineIndex!==cy)return[{m:view}];
  const at=Math.max(0,Math.min(cols-1,cx-left)),
    before=view.slice(0,at),
    ch=view[at]??" ",
    after=view.slice(at+1);
  return[{m:before},{m:ch,bg:"#FFCC00",clr:"Black"},...(after?[{m:after}]:[])];
};
const bar=(text,clr,bg)=>[{m:text.slice(0,cols).padEnd(cols),clr,bg}];
const header=()=>bar(`nano 1.2.3   ${fileName}${dirty?" (modified)":""}`,"BrightWhite","#012456");
const footer=()=>[
  bar(message||"F2 save   Esc exit   arrows move","White","#0b5308"),
  bar(`line ${cy+1}/${lines.length}  col ${cx+1}  ${cols}x${rows}`,"BrightWhite","#3A96DD"),
];
const render=()=>{
  if(cx<left)left=cx;
  if(cx>=left+cols)left=cx-cols+1;
  if(cy<top)top=cy;
  if(cy>=top+editRows)top=cy-editRows+1;
  const area=[];
  for(let r=0;r<editRows;r++){
    const i=top+r;
    area.push(i<lines.length?segmentsFor(lines[i],i):[]);
  }
  draw([header(),...area,...footer()]);
};
render();
let i=keyboardInputBuffer.getValue().length;
while(!quit&&!signal.aborted){
  await sleep(50);
  const keys=keyboardInputBuffer.getValue();
  if(keys.length<=i)continue;
  for(;i<keys.length;i++)handle(keys[i]);
  if(quit||signal.aborted)break;
  render();
}
if(signal.aborted)setLogs([...base,...handleBase]);
else setLogs([...base,{t:"nl"},{t:"l",m:`nano: closed ${fileName}${dirty?" (unsaved changes)":""}`,clr:"Gray"},{t:"nl"}]);
