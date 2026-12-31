const{setLogs,mods,dirTree,vars,lib:{parsePath},args,keyboardInputBuffer,signal,logs:initialLogs}=mbshBridge;
if(typeof setLogs!=="function"){
  mbshBridge.console.log("\\Rednano: this shell does not pass setLogs to scripts\\End");
  return;
}
const pkgInfo=await fetch("https://raw.githubusercontent.com/Beansite-Dev/bpkg/main/repo/nano/src/pkg.json").then(r=>r.ok?r.json():{version:[2,12,87]}).catch(()=>({version:[2,12,87]}));
const version=pkgInfo.version;
const versionNum=(version)=>version.join(".");
const sleep=(timeoutMs)=>new Promise(r=>setTimeout(r,timeoutMs));
const getMsg=(str)=>str instanceof Error?str.message:String(str);
const splitName=(name)=>{
  const dotIndex=name.lastIndexOf(".");
  return dotIndex>0?{name:name.slice(0,dotIndex),type:name.slice(dotIndex+1)}:{name:name,type:""};
};
const findId=(dir,fileName)=>{
  const{name,type}=splitName(fileName);
  const hit=Object.entries(mods.getDirectoryContents(dir).data)
    .find(([,entry])=>!entry.metadata.typeof.directory&&entry.name===name&&(entry.type??"")===type);
  return hit?.[0];
};
if(!Object.hasOwn(vars,"screenX")||!Object.hasOwn(vars,"screenY")){
  setLogs(log=>[...log,{t:"nl"},{t:"l",m:"nano: couldn't get screen dimensions",clr:"Red"},{t:"nl"}]);
  return;
}
const cols=Math.max(20,Number(vars.screenX)||80);
const rows=Math.max(6,Number(vars.screenY)||24);
const editRows=rows-3;
const base=[...initialLogs];
const handleBase=[{t:"nl"}];
const draw=(screen)=>setLogs([//...base,
  ...screen.flatMap((segs,rowIndex)=>[
  ...segs.map(s=>({t:"l",...s})),
  ...(rowIndex<screen.length-1?[{t:"nl"}]:[]),
]),...handleBase]);
const fileArg=args[1];
if(!fileArg){
  setLogs(log=>[...log,{t:"nl"},{t:"l",m:"nano: no file specified",clr:"Red"},{t:"nl"}]);
  return;
}
if(fileArg==="help"){
  setLogs(log=>[...log,{t:"nl"},{t:"l",m:"Usage:"},{t:"nl"},{t:"l",m:"nano <file>"},{t:"nl"}]);
  return;
}
const cwd=(()=>{try{return mods.getNamesFromUuids([...(dirTree??[])]);}catch{return[];}})();
let path=[],
  dirUuids=[],
  lines=[""],
  cursorX=0,cursorY=0,top=0,left=0,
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
  setLogs(log=>[...log,{t:"nl"},{t:"l",m:`nano: ${getMsg(e)}`,clr:"Red"},{t:"nl"}]);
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
    message=`save failed: ${getMsg(e)}`;
  }
};
const insert=(s)=>{
  const line=lines[cursorY];
  lines[cursorY]=line.slice(0,cursorX)+s+line.slice(cursorX);
  cursorX+=s.length;
  dirty=true;
};
const backspace=()=>{
  if(cursorX>0){
    const line=lines[cursorY];
    lines[cursorY]=line.slice(0,cursorX-1)+line.slice(cursorX);
    cursorX--;
    dirty=true;
  }else if(cursorY>0){
    cursorX=lines[cursorY-1].length;
    lines[cursorY-1]=lines[cursorY-1]+lines[cursorY];
    lines.splice(cursorY,1);
    cursorY--;
    dirty=true;
  }
};
const del=()=>{
  const line=lines[cursorY];
  if(cursorX<line.length){
    lines[cursorY]=line.slice(0,cursorX)+line.slice(cursorX+1);
    dirty=true;
  }else if(cursorY<lines.length-1){
    lines[cursorY]=line+lines[cursorY+1];
    lines.splice(cursorY+1,1);
    dirty=true;
  }
};
const newline=()=>{
  const line=lines[cursorY];
  lines[cursorY]=line.slice(0,cursorX);
  lines.splice(cursorY+1,0,line.slice(cursorX));
  cursorY++;
  cursorX=0;
  dirty=true;
};
const handle=(key)=>{
  message="";
  if(key==="Ctrl+x"||key==="Escape"){
    if(dirty&&!discard){
      discard=true;
      message="Ctrl+X again discards, Ctrl+O saves";
    }else quit=true;
    return;
  }
  if(key==="Ctrl+o"){save();return;}
  if(key==="ArrowLeft"){cursorX>0?cursorX--:cursorY>0&&(cursorY--,cursorX=lines[cursorY].length);return;}
  if(key==="ArrowRight"){cursorX<lines[cursorY].length?cursorX++:cursorY<lines.length-1&&(cursorY++,cursorX=0);return;}
  if(key==="ArrowUp"){cursorY>0&&(cursorY--,cursorX=Math.min(cursorX,lines[cursorY].length));return;}
  if(key==="ArrowDown"){cursorY<lines.length-1&&(cursorY++,cursorX=Math.min(cursorX,lines[cursorY].length));return;}
  if(key==="Home"){cursorX=0;return;}
  if(key==="End"){cursorX=lines[cursorY].length;return;}
  if(key==="Backspace"){backspace();return;}
  if(key==="Delete"){del();return;}
  if(key==="Enter"){newline();return;}
  if(key==="Tab"){insert("  ");return;}
  if(key.length===1)insert(key);
};
const segmentsFor=(line,lineIndex)=>{
  const view=line.slice(left,left+cols);
  if(lineIndex!==cursorY)return[{m:view}];
  const at=Math.max(0,Math.min(cols-1,cursorX-left));
  const before=view.slice(0,at);
  const ch=view[at]??" ";
  const after=view.slice(at+1);
  return[{m:before},{m:ch,bg:"#FFCC00",clr:"Black"},...(after?[{m:after}]:[])];
};
const bar=(text,color,bg)=>[{m:text.slice(0,cols).padEnd(cols),clr: color,bg}];
const header=()=>bar(`nano ${versionNum(version)}   ${fileName}${dirty?" (modified)":""}`,"BrightWhite","#757575");
const footer=()=>[
  bar(message||"Ctrl+O save   Ctrl+X exit   arrows move","White","#757575"),
  bar(`line ${cursorY+1}/${lines.length}  col ${cursorX+1}  ${cols}x${rows}`,"BrightWhite","#757575"),
];
const render=()=>{
  if(cursorX<left)left=cursorX;
  if(cursorX>=left+cols)left=cursorX-cols+1;
  if(cursorY<top)top=cursorY;
  if(cursorY>=top+editRows)top=cursorY-editRows+1;
  const area=[];
  for(let row=0;row<editRows;row++){
    const i=top+row;
    area.push(i<lines.length?segmentsFor(lines[i],i):[]);
  }
  draw([header(),...area,...footer()]);
};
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
else setLogs([...base,{t:"nl"},{t:"l",m:`nano: closed ${fileName}${dirty?" (unsaved changes)":""}`,clr:"Gray"},{t:"nl"}]);
