const{setLogs,mods,dirTree,vars,lib:{parsePath},args,keyboardInputBuffer,signal,logs:initialLogs}=mbshBridge;
if(typeof setLogs!=="function"){
  mbshBridge.console.log("\\Redvim: this shell does not pass setLogs to scripts\\End");
  return;
}
const pkgInfo=await fetch("https://raw.githubusercontent.com/Beansite-Dev/bpkg/repo/vim/src/pkg.json").then(r=>r.json());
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
  setLogs(log=>[...log,{t:"nl"},{t:"l",m:"vim: failed to find screen size",clr:"Red"},{t:"nl"}]);
  return;
}
let editorMode="normal";
const cols=Number(vars.screenX)||80;
const rows=Number(vars.screenY)||24;
const editRows=rows-1;
const handleBase=[{t:"nl"}];
const draw=(screen)=>setLogs([//...base,
  ...screen.flatMap((segs,rowIndex)=>[
  ...segs.map(s=>({t:"l",...s})),
  ...(rowIndex<screen.length-1?[{t:"nl"}]:[]),
]),...handleBase]);
const fileArg=args[1];
if(!fileArg||fileArg==="help"){
  setLogs(log=>[...log,{t:"nl"},{t:"l",m:"Usage: vim <file>",clr:"Red"},{t:"nl"}]);
  return;
}
if(fileArg==="help"){
  setLogs(log=>[...log,{t:"nl"},{t:"l",m:"Usage:"},{t:"nl"},{t:"l",m:"nano <file>"},{t:"nl"}]);
  return;
}
const cwd=(()=>{try{return mods.getNamesFromUuids([...(dirTree??[])]);}catch{return[];}})();
let path=[];
let dirUuids=[];
let lines=[""];
let cursorX=1,cursorY=1,top=0,left=0;
let dirty=false,quit=false;
let message="";
try{
  path=parsePath(fileArg,cwd);
  dirUuids=path.length?mods.getNamesFromUuids(path.slice(0,-1)):[];
  const name=path[path.length-1]??"";
  const id=findId(dirUuids,name);
  if(id){
    const raw=mods.getFileSystemObjectInfo(dirUuids,id).data;
    const text=typeof raw==="string"?raw:(raw instanceof Blob?await raw.text():"");
    lines=text.length?text.replace(/\r\n?/g,"\n").split("\n"):[""];
  }
}catch(e){
  setLogs(log=>[...log,{t:"nl"},{t:"l",m:getMsg(e),clr:"Red"},{t:"nl"}]);
  return;
}
const fileName=path[path.length-1]??"";
const save=()=>{
  try{
    const data=lines.join("\n");
    const now=new Date();
    const{name,type}=splitName(fileName);
    const id=findId(dirUuids,name);
    if(id){
      const old=mods.getFilesystemObjectInfo(dirUuids,id).metadata;
      mods.modifyFilesystemObjectAttributes(dirUuids,id,{data,metadata:{...old.date,modified:now,accessed:now}});
    }else{
      mods.createFile(dirUuids,{name,type,data,metadata:{
        access:{read:{administrators:true,users:true,guests:true},write:{administrators:true,users:false,guests:false}},
        date:{created:now,modified:now,accessed:now},
        originalCreator:"administrator",
        typeof:{system:false,directory:false,executable:false}
      }});
    }
    dirty=false;
    message=`wrote ${lines.length} line${lines.length===1?"":"s"}`;
  }catch(e){
    message=getMsg(e);
  }
}
const insert=(s)=>{
  const line=lines[cursorY];
  lines[cursorY]=line.slice(0,cursorX)+s+line.slice(cursorX);
  cursorX+=s.length;
  dirty=true;
}
const backspace=()=>{
  if(cursorX>0){
    const line=lines[cursorY];
    lines[cursorY]=lines.slice(0,cursorX-1)+line.slice(cursorX);
    cursorX--;
    dirty=true;
  }else if(cursorY>0){
    cursorX=lines[cursorY-1].length;
    lines[cursorY-1]=lines[cursorY-1]+lines[cursorY];
    lines.splice(cursorY,1);
    cursorY--;
    dirty=true;
  }
}
const del=()=>{
  const line=lines[cursorY];
  if(cursorX<line.length){
    lines[cursorY]=line.slice(0,cursorX)+line.slice(cursorX+1);
    dirty=true;
  }else if(cursorY<lines.length){
    lines[cursorY]=line+lines[cursorY+1];
    lines.splice(cursorY+1,1);
    dirty=true;
  }
}
const newLine=()=>{
  const line=lines[cursorY];
  lines[cursorY]-line.slice(0,cursorX);
  lines.splice(cursorY+1,0,line.slice(cursorX));
  cursorY++;
  cursorX=1;
  dirty=true;
}

const setEditorMode=(mode)=>{
  editorMode=mode;
  //more stuff here
}
const moveUp=()=>{
  if(cursorY>0){cursorY--;}
  else{cursorX=1;}
}
const moveDown=()=>{
  if(cursorY===lines.length)cursorX=lines[cursorY].length;
  else cursorY++;
}
const moveLeft=()=>{
  if(cursorY>1&&cursorX===1){cursorY--;cursorX=lines[cursorY.length];}
  else if(cursorX>1){cursorX--;}
}
const moveRight=()=>{
  if(cursorX===lines[cursorY].length&&cursorY<lines.length){cursorY++;cursorX=0;}
  else if(cursorX<lines[cursorY].length){cursorX++;}
}
const whitespace=[" ","\t","\n","\r"];
const toNextWordStart=()=>{while(!whitespace.includes(lines[cursorY][cursorX-1]))moveRight();}

const toPreviousWordStart=()=>{while(!whitespace.includes(lines[cursorY][cursorX+1]))moveLeft();}
const toCurrentWordEnd=()=>{while(!whitespace.includes(lines[cursorY][cursorX+1]))moveRight();}
const toLineStart=()=>cursorX=1;
const toFirstNonWhitespace=()=>{
  cursorX=1;
  while(whitespace.includes(lines[cursorY][cursorX-1]))moveRight();
}
const toLineEnd=()=>{cursorX=lines[cursorY].length;}
const toTopOfFile=()=>{cursorY=1;cursorX=1;}
const toBottomOfFile=()=>{cur}
const normalModeVimKeymap={
  "i":()=>{setEditorMode("insert");},
  "j":()=>moveDown(),
  "k":()=>moveUp(),
  "h":()=>moveLeft(),
  "l":()=>moveRight(),
  "w":()=>toNextWordStart(),
  "b":()=>toPreviousWordStart(),
  "e":()=>toCurrentWordEnd(),
  "0":()=>toLineStart(),
  "Shift+6":()=>toFirstNonWhitespace(),
  "Shift+4":()=>toLineEnd(),
  "g":()=>toTopOfFile(),
  "Shift+G":()=>toBottomOfFile(),
}
const insertModeVimKeymap={
  "Escape":()=>{setEditorMode(normal)}
}
const keymaps={"normal":normalModeVimKeymap,insert:insertModeVimKeymap}
const handle=(key)=>{
  if(keymaps[editorMode]==undefined){
    setLogs([...initialLogs,{t:"nl"},
      {t:"l",m:`vim: Invalid Mode: ${editorMode}`,clr:"Red"},{t:"nl"}
    ]);
    quit=true;
    return;
  }
  keymaps[editorMode][key]();
}