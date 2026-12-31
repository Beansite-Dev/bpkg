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
const cols=Number(vars.screenX)||80;
const rows=Number(vars.screenY)||24;
const editRows=rows-1;
const handleBase=[{t:"nl"}];
const draw=(screen)=>setLogs([...initialLogs,...screen.flatMap((segs,rowIndex)=>[
  ...segs.map(s=>({t:"l",...s})),
  ...(rowIndex<screen.length-1?[{t:"nl"}]:[]),
]),...handleBase]);
