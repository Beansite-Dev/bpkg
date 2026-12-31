const{console:{log},mods,dirTree,lib:{parsePath,parseLog},signal,args,setLogs}=mbshBridge;
if(typeof setLogs!=="function"){log("\\Redgit: this shell does not pass setLogs to scripts\\End");return;}
const msg=(e)=>e instanceof Error?e.message:String(e);
const enc=new TextEncoder();
const dec=new TextDecoder("utf-8",{fatal:true});
const fileMeta=(when,executable=false)=>{const t=when instanceof Date&&!isNaN(when)?when:new Date();return{access:{read:{administrators:true,users:true,guests:true},write:{administrators:true,users:true,guests:false}},date:{created:t,modified:t,accessed:t},originalCreator:"git",typeof:{system:false,directory:false,executable}};};
const dirMeta=(when)=>({...fileMeta(when,false),originalCreator:"git",typeof:{system:false,directory:true,executable:false}});
const isDirEntry=(e)=>!!e.metadata.typeof.directory;
const labelOf=(e)=>isDirEntry(e)?e.name:(e.type?`${e.name}.${e.type}`:e.name);
const splitName=(n)=>{const dot=n.lastIndexOf(".");return dot>0?{name:n.slice(0,dot),type:n.slice(dot+1)}:{name:n,type:""};};
const rmrfWasm=(FS,p)=>{try{const st=FS.stat(p);if(FS.isDir(st.mode)){for(const e of FS.readdir(p)){if(e==="."||e==="..")continue;rmrfWasm(FS,p+"/"+e);}FS.rmdir(p);}else FS.unlink(p);}catch{};};
let pushFailed=false;
const stdoutCapture={lines:[]};
const stderrCapture={lines:[]};
let inAsync=false;
let progressParts=null;
let progressPhase=null;
let lastNetKb=0;
const normalizeChunk=(s)=>String(s).replace(/^Counting objects:/,'remote: Counting objects:').replace(/^Compressing objects:/,'remote: Compressing objects:').replace(/^Enumerating objects:/,'remote: Enumerating objects:');
const phaseOf=(s)=>{const t=String(s).trim().replace(/^remote:\s*/,'');const m=t.match(/^([^0-9%]*?)(?:\s*[\d%])/);return m?m[1].trim():t;};
const transformChunk=(s)=>{
  let m=String(s).match(/^Resolving deltas (\d+)\/(\d+)$/);
  if(m&&m[1]===m[2])return `Resolving deltas: 100% (${m[1]}/${m[2]}), done.`;
  m=String(s).match(/^net\s+\d+%\s*\(\s*(\d+)\s*kb,\s*(\d+)\/(\d+)\s*\)/);
  if(m&&m[2]===m[3]){const mb=(parseInt(m[1],10)/1024).toFixed(2);return `Receiving objects: 100% (${m[2]}/${m[3]}), ${mb} MiB, done.`;}
  return String(s);
};
globalThis.wasmGitModuleOverrides={
  print:(t)=>{
    const raw=String(t);
    stdoutCapture.lines.push(raw);
    if(!inAsync)return;
    // capture net kb for later synthesis
    const m=raw.match(/net\s+\d+%\s*\(\s*(\d+)\s*kb/);
    if(m)lastNetKb=parseInt(m[1],10);
  },
  printErr:(t)=>{
    const raw=String(t);
    stderrCapture.lines.push(raw);
  }
};
const pushDir=async(FS,virtualNames,wasmPath)=>{
  let uuidPath=[];
  try{uuidPath=mods.getUuidsFromDirectoryNames(virtualNames);}catch{uuidPath=[];}
  try{FS.mkdir(wasmPath);}catch{}
  let dir;
  try{dir=mods.getDirectoryContents(uuidPath);}catch{return;}
  for(const [uuid,entry] of Object.entries(dir.data)){
    if(entry?.metadata?.typeof?.system)continue;
    const childNames=[...virtualNames,entry.name];
    const fileName=labelOf(entry);
    const childWasm=wasmPath+"/"+fileName;
    if(isDirEntry(entry))await pushDir(FS,childNames,childWasm);
    else{
      const data=entry.data;
      let bytes;
      try{
        if(data instanceof Blob)bytes=new Uint8Array(await data.arrayBuffer());
        else if(typeof data==="string")bytes=enc.encode(data);
        else bytes=enc.encode(data==null?"":String(data));
        FS.writeFile(childWasm,bytes);
      }catch(e){
        pushFailed=true;
        try{FS.unlink(childWasm);FS.writeFile(childWasm,bytes);}catch{pushFailed=true;}
      }
    }
  }
};
const pullDir=async(FS,wasmPath,uuidPath)=>{
  let existing={};
  try{existing=mods.getDirectoryContents(uuidPath).data;}catch{existing={};}
  const byLabel=new Map();
  for(const [uuid,entry] of Object.entries(existing))byLabel.set(labelOf(entry),{uuid,entry});
  let entries=[];
  try{entries=FS.readdir(wasmPath);}catch{entries=[];}
  const present=new Set();
  for(const name of entries){
    if(name==="."||name==="..")continue;
    present.add(name);
    const full=wasmPath+"/"+name;
    let st;
    try{st=FS.stat(full);}catch{continue;}
    const hit=byLabel.get(name);
    const isExec=!!(st.mode & 0o111);
    if(FS.isDir(st.mode)){
      let childUuids;
      if(hit&&isDirEntry(hit.entry)){
        childUuids=[...uuidPath,hit.uuid];
        try{mods.modifyFilesystemObjectAttributes(uuidPath,hit.uuid,{metadata:{...hit.entry.metadata,date:{...hit.entry.metadata.date,modified:new Date(),accessed:new Date()}}});}catch{}
      }else{
        if(hit&&!isDirEntry(hit.entry))continue;
        try{childUuids=[...uuidPath,mods.createDirectory(uuidPath,{name,data:{},metadata:dirMeta(new Date())})];}
        catch{continue;}
      }
      await pullDir(FS,full,childUuids);
    }else{
      let bytes;
      try{bytes=FS.readFile(full);}catch{continue;}
      if(!(bytes instanceof Uint8Array))bytes=new Uint8Array(bytes);
      let text=null;
      try{text=dec.decode(bytes);}catch{text=null;}
      const data=text!==null?text:new Blob([bytes]);
      if(hit&&!isDirEntry(hit.entry)){
        const prev=hit.entry.metadata;
        const meta={
          access:prev.access,
          date:{created:prev.date.created,modified:new Date(),accessed:new Date()},
          originalCreator:prev.originalCreator,
          typeof:{system:prev.typeof.system,directory:false,executable:prev.typeof.executable||isExec},
        };
        try{mods.modifyFilesystemObjectAttributes(uuidPath,hit.uuid,{data,metadata:meta});}catch{}
      }else{
        if(hit&&isDirEntry(hit.entry))continue;
        const{name:baseName,type}=splitName(name);
        const meta=fileMeta(new Date(),isExec);
        try{mods.createFile(uuidPath,{name:baseName,type,data,metadata:meta});}catch{}
      }
    }
  }
  if(pushFailed)return;
  for(const [uuid,entry] of Object.entries(existing)){
    if(present.has(labelOf(entry)))continue;
    if(entry?.metadata?.typeof?.system)continue;
    try{mods.deleteFilesystemObject(uuidPath,uuid);}catch{}
  }
};
const deriveCloneDir=(url)=>{
  let end=url.length;
  while(end>0 && (url[end-1]==="/"||url[end-1]==="\\"))end--;
  let start=end;
  while(start>0 && url[start-1]!=="/" && url[start-1]!=="\\" && url[start-1]!==":")start--;
  let len=end-start;
  const base=url.slice(start,end);
  if(len>4 && base.endsWith(".git"))len-=4;
  if(!len)return null;
  return url.slice(start,start+len);
};
await (async()=>{
  const cwd=(()=>{try{return mods.getNamesFromUuids([...(dirTree??[])]);}catch{return[]}})();
  const proxyUrl=(u)=>/^https?:\/\/github\.com\//.test(u)?u.replace(/^https?:\/\/github\.com\//,"https://cors.isomorphic-git.org/github.com/"):u;
  const gitArgs=args.slice(1).map(proxyUrl);
  if(gitArgs.length===0){log("Usage: git <command> [args...]");return;}
  if(gitArgs[0]==="clone" && gitArgs.length===2){
    const d=deriveCloneDir(gitArgs[1]);
    if(d)gitArgs.push(d);
  }
  if(gitArgs[0]==="clone" && gitArgs.length>=3){
    log(`Cloning into '${gitArgs[2]}'...`);
  }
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
  const asyncCmds=new Set(["clone","fetch","push","pull"]);
  const isAsync=asyncCmds.has(gitArgs[0]);
  inAsync=isAsync;
  progressParts=null;
  progressPhase=null;
  lastNetKb=0;
  stdoutCapture.lines=[];
  stderrCapture.lines=[];
  let failed=false;
  let exitCode=0;
  try{
    const rc=git.callMain(gitArgs);
    if(typeof rc==="number" && rc!==0){failed=true;exitCode=rc;}
    if(isAsync){
      const deadline=Date.now()+120000;
      let lastTotal=stdoutCapture.lines.length+stderrCapture.lines.length;
      let stable=0;
      while(Date.now()<deadline){
        await new Promise(r=>setTimeout(r,250));
        const cur=stdoutCapture.lines.length+stderrCapture.lines.length;
        if(cur===lastTotal)stable++;else{stable=0;lastTotal=cur;}
        let wtReady=false;
        if(gitArgs[0]==="clone"){
          try{
            const wt=FS.readdir("/work/"+gitArgs[2]).filter(x=>x!=="."&&x!=="..");
            wtReady=wt.some(x=>x!==".git");
          }catch{}
        }
        if(wtReady && stable>=2)break;
        if(!wtReady && stable>=4)break;
      }
      // post-process captured clone output into clean progress lines
      const renderTerminal=(lines)=>{
        const out=[];let cur='';
        for(const raw of lines){
          for(const ch of String(raw)){
            if(ch==='\r')cur='';
            else if(ch==='\n'){if(cur.trim()!=='')out.push(cur);cur='';}
            else cur+=ch;
          }
          if(cur.trim()!==''){out.push(cur);cur='';}
        }
        if(cur.trim()!=='')out.push(cur);
        return out;
      };
      for(const raw of [...stdoutCapture.lines,...stderrCapture.lines]){
        const nm=String(raw).match(/net\s+\d+%\s*\(\s*(\d+)\s*kb/);
        if(nm)lastNetKb=parseInt(nm[1],10);
      }
      const cleanLines=renderTerminal([...stdoutCapture.lines,...stderrCapture.lines]);
      const filtered=[];
      let totalN=null;
      for(const line of cleanLines){
        const n=normalizeChunk(line.trim());
        if(/^Resolving deltas 0\/0$/.test(n))continue;
        if(/net\s+\d+%/.test(n)){
          const nm=n.match(/net\s+\d+%\s*\(\s*(\d+)\s*kb/);
          if(nm)lastNetKb=parseInt(nm[1],10);
          continue;
        }
        const isIntermediateCounting=/Counting objects:/.test(n)&&!/done\./.test(n);
        const isIntermediateCompressing=/Compressing objects:/.test(n)&&!/done\./.test(n);
        const rmm=n.match(/^Resolving deltas (\d+)\/(\d+)$/);
        const isIntermediateResolving=!!rmm&&rmm[1]!==rmm[2];
        if(isIntermediateCounting||isIntermediateCompressing||isIntermediateResolving)continue;
        if(/\bTotal\b/.test(n)){
          filtered.push(n);
          const tm=n.match(/Total (\d+)/);
          if(tm){
            totalN=tm[1];
            const mb=lastNetKb?(lastNetKb/1024).toFixed(2):null;
            const recv=mb?`Receiving objects: 100% (${totalN}/${totalN}), ${mb} MiB, done.`:`Receiving objects: 100% (${totalN}/${totalN}), done.`;
            filtered.push(recv);
          }
          continue;
        }
        if(rmm&&rmm[1]===rmm[2]){filtered.push(`Resolving deltas: 100% (${rmm[1]}/${rmm[2]}), done.`);continue;}
        filtered.push(transformChunk(n));
      }
      for(const l of filtered){
        setLogs(prev=>[...prev,...parseLog(l),{t:'nl'}]);
      }
    }
    inAsync=false;
    progressParts=null;
    progressPhase=null;
    lastNetKb=0;
  }catch(e){
    inAsync=false;
    progressParts=null;
    progressPhase=null;
    lastNetKb=0;
    failed=true;
    const s=String(e);
    const m=s.match(/^(\d+):\s*/);
    if(m){exitCode=parseInt(m[1],10);stderrCapture.lines.push(s.slice(m[0].length));}
    else stderrCapture.lines.push(s);
  }
  // detect failure from stderr for async ops
  const allText=[...stdoutCapture.lines,...stderrCapture.lines].join("\n");
  if(/\b(ERROR|Bad news|fatal|error parsing)\b/.test(allText) && !failed){
    // only mark failed if clone did not produce refs
    if(gitArgs[0]!=="clone") failed=true;
    else {
      const dest=gitArgs[2];
      let ok=false;
      try{const rd=FS.readdir("/work/"+dest+"/.git/refs/heads");const pd=FS.readdir("/work/"+dest+"/.git/objects/pack");ok=rd.length>2||pd.some(x=>x.endsWith(".pack"));}catch{}
      if(!ok) failed=true;
    }
  }
  let rootUuidPath=[];
  try{rootUuidPath=mods.getUuidsFromDirectoryNames(cwd);}catch{rootUuidPath=[];}
  try{await pullDir(FS,"/work",rootUuidPath);}catch(e){log(`\\Redgit: pull failed: ${msg(e)}\\End`);}
  if(!isAsync){
    const all=[...stdoutCapture.lines,...stderrCapture.lines];
    for(const raw of all){
      for(const line of String(raw).split(/\r?\n/)){
        if(line==="")continue;
        setLogs(prev=>[...prev,...parseLog(line),{t:"nl"}]);
      }
    }
  }
  inAsync=false;
  progressParts=null;
  progressPhase=null;
  lastNetKb=0;
  if(failed)log(`\\Redgit: command failed${exitCode?` (exit ${exitCode})`:""}\\End`);
})();