const{console:{log},mods,dirTree,lib:{parsePath},signal,args,setLogs}=mbshBridge;
if(typeof setLogs!=="function"){log("\\Redgit: this shell does not pass setLogs to scripts\\End");return;}
const msg=(e)=>e instanceof Error?e.message:String(e);
const enc=new TextEncoder();
const dec=new TextDecoder("utf-8",{fatal:true});
const fileMeta=(when)=>{const t=when instanceof Date&&!isNaN(when)?when:new Date();return{access:{read:{administrators:true,users:true,guests:true},write:{administrators:true,users:true,guests:false}},date:{created:t,modified:t,accessed:t},originalCreator:"git",typeof:{system:false,directory:false,executable:false}};};
const dirMeta=(when)=>({...fileMeta(when),originalCreator:"git",typeof:{system:false,directory:true,executable:false}});
const isDirEntry=(e)=>!!e.metadata.typeof.directory;
const labelOf=(e)=>isDirEntry(e)?e.name:(e.type?`${e.name}.${e.type}`:e.name);
const splitName=(n)=>{const dot=n.lastIndexOf(".");return dot>0?{name:n.slice(0,dot),type:n.slice(dot+1)}:{name:n,type:""};};
const rmrfWasm=(FS,p)=>{try{const st=FS.stat(p);if(FS.isDir(st.mode)){for(const e of FS.readdir(p)){if(e==="."||e==="..")continue;rmrfWasm(FS,p+"/"+e);}FS.rmdir(p);}else FS.unlink(p);}catch{}};
let pushFailed=false;
const pushDir=async(FS,virtualNames,wasmPath)=>{let uuidPath=[];try{uuidPath=mods.getUuidsFromDirectoryNames(virtualNames);}catch{uuidPath=[];}try{FS.mkdir(wasmPath);}catch{}let dir;try{dir=mods.getDirectoryContents(uuidPath);}catch{return;}for(const [uuid,entry] of Object.entries(dir.data)){const childNames=[...virtualNames,entry.name];const fileName=labelOf(entry);const childWasm=wasmPath+"/"+fileName;if(isDirEntry(entry))await pushDir(FS,childNames,childWasm);else{const data=entry.data;let bytes;try{if(data instanceof Blob)bytes=new Uint8Array(await data.arrayBuffer());else if(typeof data==="string")bytes=enc.encode(data);else bytes=enc.encode(data==null?"":String(data));FS.writeFile(childWasm,bytes);}catch(e){pushFailed=true;try{FS.unlink(childWasm);FS.writeFile(childWasm,bytes);}catch{pushFailed=true;}}}}};
const pullDir=async(FS,wasmPath,uuidPath)=>{
  let existing={};
  try{existing=mods.getDirectoryContents(uuidPath).data;}catch{existing={};}
  const byLabel=new Map();
  for(const [uuid,entry] of Object.entries(existing))byLabel.set(labelOf(entry),{uuid,entry});
  let entries=[];try{entries=FS.readdir(wasmPath);}catch{entries=[];}
  const present=new Set();
  for(const name of entries){
    if(name==="."||name==="..")continue;
    present.add(name);
    const full=wasmPath+"/"+name;
    let st;try{st=FS.stat(full);}catch{continue;}
    const hit=byLabel.get(name);
    if(FS.isDir(st.mode)){
      let childUuids;
      if(hit&&isDirEntry(hit.entry))childUuids=[...uuidPath,hit.uuid];
      else{
        try{childUuids=[...uuidPath,mods.createDirectory(uuidPath,{name,data:{},metadata:dirMeta(new Date())})];}
        catch{continue;}
      }
      await pullDir(FS,full,childUuids);
    }else{
      let bytes;try{bytes=FS.readFile(full);}catch{continue;}
      if(!(bytes instanceof Uint8Array))bytes=new Uint8Array(bytes);
      let text=null;try{text=dec.decode(bytes);}catch{text=null;}
      const data=text!==null?text:new Blob([bytes]);
      if(hit&&!isDirEntry(hit.entry)){
        try{mods.modifyFilesysteObjectAttributes(uuidPath,hit.uuid,{data});}catch{}
      }else{
        if(hit&&isDirEntry(hit.entry))continue;
        const{name:baseName,type}=splitName(name);
        try{mods.createFile(uuidPath,{name:baseName,type,data,metadata:fileMeta(new Date())});}catch{}
      }
    }
  }
  if(pushFailed)return;
  for(const [uuid,entry] of Object.entries(existing)){
    if(present.has(labelOf(entry)))continue;
    if(entry.metadata.typeof.system)continue;
    try{mods.deleteFilesystemObject(uuidPath,uuid);}catch{}
  }
};
(async()=>{
  const cwd=(()=>{try{return mods.getNamesFromUuids([...(dirTree??[])]);}catch{return[]}})();
  const proxyUrl=(u)=>/^https?:\/\/github\.com\//.test(u)?u.replace(/^https?:\/\/github\.com\//,"https://cors.isomorphic-git.org/github.com/"):u;
  const gitArgs=args.slice(1).map(proxyUrl);
  if(gitArgs.length===0){log("Usage: git <command> [args...]");return;}
  log("\\Cyanloading wasm-git...\\End");
  let initGit;
  try{const mod=await import("https://cdn.jsdelivr.net/npm/wasm-git@0.0.17/lg2_async.js");initGit=mod.default||mod;}catch(e){log(`\\Redgit: failed to load wasm-git: ${msg(e)}\\End`);return;}
  let git;
  try{git=await initGit();}catch(e){log(`\\Redgit: failed to init wasm-git: ${msg(e)}\\End`);return;}
  const FS=git.FS;
  pushFailed=false;
  rmrfWasm(FS,"/work");
  try{FS.mkdir("/work");}catch{}
  await pushDir(FS,cwd,"/work");
  try{FS.mkdir("/home");}catch{}
  try{FS.mkdir("/home/web_user");}catch{}
  try{FS.writeFile("/home/web_user/.gitconfig","[user]\nname = mbsh\nemail = mbsh@local\n");}catch{}
  try{FS.chdir("/work");}catch{}
  const outLines=[];const errLines=[];
  const savedLog=console.log;const savedErr=console.error;
  console.log=(...a)=>{outLines.push(a.map(String).join(" "));};
  console.error=(...a)=>{errLines.push(a.map(String).join(" "));};
  let failed=false;
  try{
    try{const result=git.callMain(gitArgs);if(result&&typeof result.then==="function")await result;}catch(e){failed=true;const m=msg(e);if(m)errLines.push(m);}
    let rootUuidPath=[];try{rootUuidPath=mods.getUuidsFromDirectoryNames(cwd);}catch{rootUuidPath=[];}
    try{
      await pullDir(FS,"/work",rootUuidPath);
    }catch(e){errLines.push(`pull failed: ${msg(e)}`);}
  }catch(e){errLines.push(`git wrapper failed: ${msg(e)}`);}
  finally{console.log=savedLog;console.error=savedErr;}
  const all=[...outLines,...errLines].flatMap(x=>String(x).split("\n"));
  for(const line of all){if(line===""&&all.length===1)continue;log(line);}
  if(failed)log("\\Redgit: command failed\\End");
})();
