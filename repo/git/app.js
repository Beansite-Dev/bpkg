const{console:{log},mods,dirTree,lib:{parsePath},signal,args,setLogs}=mbshBridge;
if(typeof setLogs!=="function"){log("\\Redgit: this shell does not pass setLogs to scripts\\End");return;}
const msg=(e)=>e instanceof Error?e.message:String(e);
const enc=new TextEncoder();
const dec=new TextDecoder("utf-8",{fatal:true});
const fileMeta=(when)=>{const t=when instanceof Date&&!isNaN(when)?when:new Date();return{access:{read:{administrators:true,users:true,guests:true},write:{administrators:true,users:true,guests:false}},date:{created:t,modified:t,accessed:t},originalCreator:"git",typeof:{system:false,directory:false,executable:false}};};
const dirMeta=(when)=>({...fileMeta(when),originalCreator:"git",typeof:{system:false,directory:true,executable:false}});
const isDirEntry=(e)=>!!e.metadata.typeof.directory;
const labelOf=(e)=>isDirEntry(e)?e.name:(e.type?`${e.name}.${e.type}`:e.name);
const findDirUuid=(pathNames,name)=>{try{const d=mods.getDirectoryContents(mods.getUuidsFromDirectoryNames(pathNames));const hit=Object.entries(d.data).find(([,v])=>isDirEntry(v)&&v.name===name);return hit?hit[0]:null;}catch{return null;}};
const findFileUuid=(pathNames,name,type)=>{try{const d=mods.getDirectoryContents(mods.getUuidsFromDirectoryNames(pathNames));const hit=Object.entries(d.data).find(([,v])=>!isDirEntry(v)&&v.name===name&&(type?v.type===type:true));return hit?hit[0]:null;}catch{return null;}};
const rmrfWasm=(FS,p)=>{try{const st=FS.stat(p);if(FS.isDir(st.mode)){for(const e of FS.readdir(p)){if(e==="."||e==="..")continue;rmrfWasm(FS,p+"/"+e);}FS.rmdir(p);}else FS.unlink(p);}catch{}};
const pushDir=async(FS,virtualNames,wasmPath)=>{let uuidPath=[];try{uuidPath=mods.getUuidsFromDirectoryNames(virtualNames);}catch{uuidPath=[];}try{FS.mkdir(wasmPath);}catch{}let dir;try{dir=mods.getDirectoryContents(uuidPath);}catch{return;}for(const [uuid,entry] of Object.entries(dir.data)){const childNames=[...virtualNames,entry.name];const fileName=isDirEntry(entry)?entry.name:(entry.type?`${entry.name}.${entry.type}`:entry.name);const childWasm=wasmPath+"/"+fileName;if(isDirEntry(entry))await pushDir(FS,childNames,childWasm);else{const data=entry.data;let bytes;if(data instanceof Blob)bytes=new Uint8Array(await data.arrayBuffer());else if(typeof data=="string")bytes=enc.encode(data);else bytes=enc.encode(data==null?"":String(data));try{FS.writeFile(childWasm,bytes);}catch{try{FS.unlink(childWasm);FS.writeFile(childWasm,bytes);}catch{}}}}};
const findChildUuid=(uuidPath,name,wantDir,type)=>{try{const d=mods.getDirectoryContents(uuidPath);const hit=Object.entries(d.data).find(([,v])=>isDirEntry(v)===wantDir&&v.name===name&&(wantDir?true:(type?v.type===type:true)));return hit?hit[0]:null;}catch{return null;}};
const pullDir=async(FS,wasmPath,uuidPath)=>{let entries;try{entries=FS.readdir(wasmPath);}catch{return;}for(const name of entries){if(name=="."||name=="..")continue;const full=wasmPath+"/"+name;let st;try{st=FS.stat(full);}catch{continue;}const isDir=FS.isDir(st.mode);if(isDir){let dirUuid=findChildUuid(uuidPath,name,true);if(!dirUuid){try{dirUuid=mods.createDirectory(uuidPath,{name,data:{},metadata:dirMeta(new Date())});}catch{dirUuid=null;}}if(dirUuid)await pullDir(FS,full,[...uuidPath,dirUuid]);}else{let bytes;try{bytes=FS.readFile(full);}catch{continue;}if(!(bytes instanceof Uint8Array))bytes=new Uint8Array(bytes);let text=null;try{text=dec.decode(bytes);}catch{text=null;}const dot=name.lastIndexOf(".");const baseName=dot>0?name.slice(0,dot):name;const type=dot>0?name.slice(dot+1):"";const uuid=findChildUuid(uuidPath,baseName,false,type);const data=text!==null?text:new Blob([bytes]);const meta=fileMeta(new Date());if(uuid){try{mods.modifyFilesysteObjectAttributes(uuidPath,uuid,{data,metadata:meta});}catch{}}else{try{mods.createFile(uuidPath,{name:baseName,type,data,metadata:meta});}catch{}}}}};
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
  rmrfWasm(FS,"/work");
  try{FS.mkdir("/work");}catch{}
  await pushDir(FS,cwd,"/work");
  try{FS.mkdir("/home");}catch{}
  try{FS.mkdir("/home/web_user");}catch{}
  try{FS.writeFile("/home/web_user/.gitconfig","[user]\nname = mbsh\nemail = mbsh@local\n");}catch{}
  const target="/work";
  try{FS.chdir(target);}catch{try{FS.chdir("/work");}catch{}}
  const outLines=[];const errLines=[];
  const savedLog=console.log;const savedErr=console.error;
  console.log=(...a)=>{outLines.push(a.map(String).join(" "));};
  console.error=(...a)=>{errLines.push(a.map(String).join(" "));};
  let failed=false;
  try{const result=git.callMain(gitArgs);if(result&&typeof result.then==="function")await result;}catch(e){failed=true;const m=msg(e);if(m)errLines.push(m);}
  console.log=savedLog;console.error=savedErr;
  let rootUuidPath=[];try{rootUuidPath=mods.getUuidsFromDirectoryNames(cwd);}catch{rootUuidPath=[];}
  await pullDir(FS,"/work",rootUuidPath);
  const all=[...outLines,...errLines].flatMap(x=>String(x).split("\n"));
  for(const line of all){if(line===""&&all.length===1)continue;log(line);}
  if(failed)log("\\Redgit: command failed\\End");
})();