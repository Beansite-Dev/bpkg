const{setLogs,mods,dirTree,vars,lib:{parsePath},args,keyboardInputBuffer,signal,logs:initialLogs}=mbshBridge;
if(typeof setLogs!=="function"){
  mbshBridge.console.log("\\Redvim: this shell does not pass setLogs to scripts\\End");
  return;
}
const pkgInfo=await fetch("https://raw.githubusercontent.com/Beansite-Dev/bpkg/main/repo/vim/src/pkg.json").then(r=>r.json());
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
const editRows=rows-2;
const handleBase=[{t:"nl"}];
let cmdBarText="";
let isInCmdBar=false;
const draw=(screen)=>setLogs([//...base,
  ...screen.flatMap((segs,rowIndex)=>[
  ...segs.map(s=>({t:"l",...s})),
  ...(rowIndex<screen.length-1?[{t:"nl"}]:[]),
]),...handleBase]);
const fileArg=args[1];
if(!fileArg){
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
let cursorX=0,cursorY=0,top=0,left=0;
let dirty=false,quit=false;
let message="";
try{
  path=parsePath(fileArg,cwd);
  dirUuids=path.length?mods.getNamesFromUuids(path.slice(0,-1)):[];
  const name=path[path.length-1]??"";
  const id=findId(dirUuids,name);
  if(id){
    const raw=mods.getFilesystemObjectInfo(dirUuids,id).data;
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
    const id=findId(dirUuids,fileName);
    if(id){
      const old=mods.getFilesystemObjectInfo(dirUuids,id).metadata;
      mods.modifyFilesystemObjectAttributes(dirUuids,id,{data,metadata:{...old,date:{...old.date,modified:now,accessed:now}}});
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
const insert=(s,cmdBar=false)=>{
  if(cmdBar)cmdBarText+=s;
  const line=lines[cursorY];
  lines[cursorY]=line.slice(0,cursorX)+s+line.slice(cursorX);
  cursorX+=s.length;
  dirty=true;
}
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
}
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
}
const newLine=()=>{
  const line=lines[cursorY];
  lines[cursorY]=line.slice(0,cursorX);
  lines.splice(cursorY+1,0,line.slice(cursorX));
  cursorY++;
  cursorX=0;
  dirty=true;
}
//#region Helpers
const setEditorMode=(mode)=>{
  editorMode=mode;
}
const moveUp=()=>{
  if(cursorY>0){cursorY--;cursorX=Math.min(cursorX,lines[cursorY].length);}
}
const moveDown=()=>{
  if(cursorY<lines.length-1){cursorY++;cursorX=Math.min(cursorX,lines[cursorY].length);}
}
const moveLeft=()=>{
  if(cursorX>0){cursorX--;}
  else if(cursorY>0){cursorY--;cursorX=lines[cursorY].length;}
}
const moveRight=()=>{
  if(cursorX<lines[cursorY].length){cursorX++;}
  else if(cursorY<lines.length-1){cursorY++;cursorX=0;}
}
const whitespace=[" ","\t","\n","\r"];
const atEndOfLine=()=>cursorX>=lines[cursorY].length;
const atStartOfFile=()=>cursorY===0&&cursorX===0;
const atEndOfFile=()=>cursorY===lines.length-1&&atEndOfLine();
const charAtCursor=()=>lines[cursorY][cursorX]??"";
const toNextWordStart=()=>{
  if(atEndOfFile())return;
  moveRight();
  while(!atEndOfFile()&&whitespace.includes(charAtCursor()))moveRight();
}
const toPreviousWordStart=()=>{
  if(atStartOfFile())return;
  moveLeft();
  while(!atStartOfFile()&&whitespace.includes(charAtCursor()))moveLeft();
}
const toCurrentWordEnd=()=>{
  if(atEndOfFile())return;
  moveRight();
  while(!atEndOfFile()&&!whitespace.includes(charAtCursor()))moveRight();
}
const toLineStart=()=>{cursorX=0;}
const toFirstNonWhitespace=()=>{
  toLineStart();
  while(!atEndOfLine()&&whitespace.includes(charAtCursor()))cursorX++;
}
const toLineEnd=()=>{cursorX=lines[cursorY].length;}
const toTopOfFile=()=>{cursorY=0;cursorX=0;}
const toBottomOfFile=()=>{cursorY=lines.length-1;cursorX=lines[cursorY].length;}
//#endregion Helpers
//#region Keymaps
const cmds={
  ":q":()=>{
    if(dirty) message="No write since last change (add ! to override)";
    else quit=true;
  },
  ":q!":()=>{quit=true;},
  ":wq":()=>{save();quit=true;},
  ":wq!":()=>{save();quit=true;},
  ":w":save
}
const normalModeVimKeymap={
  "i":()=>{if(!isInCmdBar)setEditorMode("insert");},
  "j":()=>{if(!isInCmdBar)moveDown();else insert("j",true)},
  "k":()=>{if(!isInCmdBar)moveUp();else insert("k",true)},
  "h":()=>{if(!isInCmdBar)moveLeft();else insert("h",true)},
  "l":()=>{if(!isInCmdBar)moveRight();else insert("l",true)},
  "w":()=>{if(!isInCmdBar)toNextWordStart();else insert("w",true)},
  "b":()=>{if(!isInCmdBar)toPreviousWordStart();else insert("b",true)},
  "e":()=>{if(!isInCmdBar)toCurrentWordEnd();else insert("e",true)},
  "0":()=>{if(!isInCmdBar)toLineStart();else insert("0",true)},
  "Shift+6":()=>{if(!isInCmdBar)toFirstNonWhitespace();else insert("^",true)},
  "Shift+4":()=>{if(!isInCmdBar)toLineEnd();else insert("$",true)},
  "g":()=>{if(!isInCmdBar)toTopOfFile();else insert("g",true)},
  "Shift+G":()=>{if(!isInCmdBar)toBottomOfFile();else insert("G",true)},
  "Shift+;":()=>cmdBarText=cmdBarText.startsWith(":")?":":"",
  "Backspace":()=>{if(isInCmdBar)cmdBarText=cmdBarText.slice(0,-1)}
}
const insertModeVimKeymap={
  "Escape":()=>setEditorMode("normal"),
  "ArrowLeft":()=>moveLeft(),
  "ArrowRight":()=>moveRight(),
  "ArrowUp":()=>moveUp(),
  "ArrowDown":()=>moveDown(),
  "Home":()=>toLineStart(),
  "End":()=>toLineEnd(),
  "Backspace":()=>backspace(),
  "Delete":()=>del(),
  "Enter":()=>newLine(),
  "Tab":()=>insert("\t"),
}
const keymaps={"normal":normalModeVimKeymap,"insert":insertModeVimKeymap}
//#endregion Keymaps
//#region Handlers
const handle=(key)=>{
  if(isInCmdBar){
    if(key==="Enter"){
      const cmd=cmdBarText;
      cmdBarText="";
      isInCmdBar=false;
      if(cmds[cmd]){message="";cmds[cmd]();}
      else message=`E492: Not an editor command: ${cmd}`;
      return;
    }
    if(key==="Escape"){cmdBarText="";isInCmdBar=false;return;}
    if(key==="Backspace"||key==="Delete"){
      cmdBarText=cmdBarText.slice(0,-1);
      if(!cmdBarText.startsWith(":"))isInCmdBar=false;
      return;
    }
    if(key.length===1){cmdBarText+=key;return;}
    return;
  }
  if(editorMode==="normal"&&key===":"){
    cmdBarText=":";
    isInCmdBar=true;
    message="";
    return;
  }
  if(editorMode==="insert"&&!insertModeVimKeymap[key]&&key.length===1){message="";insert(key);return;}
  const fn=keymaps[editorMode]?.[key];
  if(fn){message="";fn();}
}
const segmentsFor=(line,lineIndex)=>{
  const view=line.slice(left,left+cols);
  if(lineIndex!==cursorY)return[{m:view}];
  const at=Math.max(0,Math.min(cols-1,cursorX-left));
  const before=view.slice(0,at);
  const ch=view[at]??" ";
  const after=view.slice(at+1);
  return[{m:before},{m:ch,bg:"#FFCC00",clr:"Black"},...after?[{m:after}]:[]];
}
const bar=(text,color,bg)=>[{m:text.slice(0,cols).padEnd(cols),clr:color,bg}];
const commandBar=()=>bar(cmdBarText,"White","Black");
// const footer=()=>[bar(message?`${message}${" ".repeat(cols-message.length-8)}`:`${editorMode==="insert"?
//   "--INSERT--":""}${" ".repeat(cols-18)}${cursorX+1},${cursorY+1}`,"White","Black")];
const footer=()=>{
  const pos=`${cursorX+1},${cursorY+1}`;
  if(message&&message.startsWith("no write"))return[bar(message+" ".repeat(Math.max(0,cols-message.length-pos.length))+pos,"White","#600000")];
  if(message&&!message.startsWith("no write"))return[bar(message+" ").repeat(Math.max(0,cols-message.length-pos.length))+pos,"White","Black"]
  if(editorMode==="insert")return[bar("--INSERT--"+" ".repeat(Math.max(0,cols-10-pos.length))+pos,"White","Black")];
  return[bar(" ".repeat(Math.max(0,cols-pos.length))+pos,"White","Black")];
}
const render=()=>{
  const areaRows=editRows-(isInCmdBar?1:0);
  if(cursorX<left)left=cursorX;
  if(cursorX>=left+cols)left=cursorX-cols+1;
  if(cursorY<top)top=cursorY;
  if(cursorY>=top+areaRows)top=cursorY-areaRows+1;
  const area=[];
  for(let row=0;row<areaRows;row++){
    const i=top+row;
    area.push(i<lines.length?segmentsFor(lines[i],i):[]);
  }
  draw([...area,...(isInCmdBar?[commandBar()]:[]),...footer()]);
}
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
if(signal.aborted)setLogs([...handleBase]);
else setLogs([...handleBase,{t:"l",m:`vim: closed ${fileName}`, clr:"Gray"},{t:"nl"}]);