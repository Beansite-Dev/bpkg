const{console:{log},mods,dirTree,lib:{parsePath,parseLog},signal,args,setLogs}=mbshBridge;
if(typeof setLogs!=="function"){log("\\Redgit: this shell does not pass setLogs to scripts\\End");return;}
const getMsg=(e)=>e instanceof Error?e.message:String(e);
const encoder=new TextEncoder();
const decoder=new TextDecoder("utf-8",{fatal:true});
const fileMetadata=(date,executable=false)=>{
  // const t=date instanceof Date&&!isNaN(date)?date:new Date();
  if(!(date instanceof Date)||isNaN(date))date=new Date();
  return{
    access:{read:{administrators:true,users:true,guests:true},write:{administrators:true,users:true,guests:false}},
    date:{created:t,modified:t,accessed:t},
    originalCreator:"git",
    typeof:{system:false,directory:false,executable}
  };
};
const dirMetadata=(date)=>({...fileMetadata(date,false),originalCreator:"git",typeof:{system:false,directory:true,executable:false}});
const isDirEntry=(e)=>!!e.metadata.typeof.directory;
const labelOf=(e)=>{
  if(isDirEntry(e))return e.name;
  return e.type?`${e.name}.${e.type}`:e.name;
}
const splitName=(name)=>{const dot=name.lastIndexOf(".");return dot>0?{name:name.slice(0,dot),type:name.slice(dot+1)}:{name:name,type:""};};
const rmrfWasm=(FS,p)=>{try{const st=FS.stat(p);if(FS.isDir(st.mode)){for(const e of FS.readdir(p)){if(e==="."||e==="..")continue;rmrfWasm(FS,p+"/"+e);}FS.rmdir(p);}else FS.unlink(p);}catch{};};
let pushFailed=false;
const stdoutCapture={lines:[]};
const stderrCapture={lines:[]};
let inAsync=false;
let progressParts=null;
let progressPhase=null;
let lastNetKb=0;
const normalizeChunk=(str)=>String(str).replace(/^Counting objects:/,'remote: Counting objects:').replace(/^Compressing objects:/,'remote: Compressing objects:').replace(/^Enumerating objects:/,'remote: Enumerating objects:');
const phaseOf=(str)=>{const t=String(str).trim().replace(/^remote:\s*/,'');const m=t.match(/^([^0-9%]*?)(?:\s*[\d%])/);return m?m[1].trim():t;};
const transformChunk=(str)=>{
  let matchedStr=String(str).match(/^Resolving deltas (\d+)\/(\d+)$/);
  if(matchedStr&&matchedStr[1]===matchedStr[2])return `Resolving deltas: 100% (${matchedStr[1]}/${matchedStr[2]}), done.`;
  matchedStr=String(str).match(/^net\s+\d+%\s*\(\s*(\d+)\s*kb,\s*(\d+)\/(\d+)\s*\)/);
  if(matchedStr&&matchedStr[2]===matchedStr[3]){const mb=(parseInt(matchedStr[1],10)/1024).toFixed(2);return `Receiving objects: 100% (${matchedStr[2]}/${matchedStr[3]}), ${mb} MiB, done.`;}
  return String(str);
};
globalThis.wasmGitModuleOverrides={
  print:(text)=>{
    const raw=String(text);
    stdoutCapture.lines.push(raw);
    if(!inAsync)return;
    // capture net kb for later synthesis
    const matchedStr=raw.match(/net\s+\d+%\s*\(\s*(\d+)\s*kb/);
    if(matchedStr)lastNetKb=parseInt(matchedStr[1],10);
  },
  printErr:(text)=>{
    const raw=String(text);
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
        else if(typeof data==="string")bytes=encoder.encode(data);
        else bytes=encoder.encode(data==null?"":String(data));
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
    let stat;
    try{stat=FS.stat(full);}catch{continue;}
    const hit=byLabel.get(name);
    const isExec=!!(stat.mode & 0o111);
    if(FS.isDir(stat.mode)){
      let childUuids;
      if(hit&&isDirEntry(hit.entry)){
        childUuids=[...uuidPath,hit.uuid];
        try{
          mods.modifyFilesystemObjectAttributes(
            uuidPath,
            hit.uuid,
            {metadata:{...hit.entry.metadata,date:{...hit.entry.metadata.date,modified:new Date(),accessed:new Date()}}}
          );
        }catch{}
      }else{
        if(hit&&!isDirEntry(hit.entry))continue;
        try{childUuids=[...uuidPath,mods.createDirectory(uuidPath,{name,data:{},metadata:dirMetadata(new Date())})];}
        catch{continue;}
      }
      await pullDir(FS,full,childUuids);
    }else{
      let bytes;
      try{bytes=FS.readFile(full);}catch{continue;}
      if(!(bytes instanceof Uint8Array))bytes=new Uint8Array(bytes);
      let text=null;
      try{text=decoder.decode(bytes);}catch{text=null;}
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
        const meta=fileMetadata(new Date(),isExec);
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
  const proxyUrl=(url)=>/^https?:\/\/github\.com\//.test(url)?url.replace(/^https?:\/\/github\.com\//,"https://cors.isomorphic-git.org/github.com/"):url;
  const gitArgs=args.slice(1).map(proxyUrl);
  if(gitArgs.length===0){log("Usage: git <command> [args...]");return;}
  if(gitArgs[0]==="clone" && gitArgs.length===2){
    const derivedDir=deriveCloneDir(gitArgs[1]);
    if(derivedDir)gitArgs.push(derivedDir);
  }
  if(gitArgs[0]==="clone" && gitArgs.length>=3){
    log(`Cloning into '${gitArgs[2]}'...`);
  }
  log("\\Cyanloading wasm-git...\\End");
  let initGit;
  try{
    const mod=await import("https://cdn.jsdelivr.net/npm/wasm-git@0.0.17/lg2_async.js");initGit=mod.default||mod;
  }catch(e){
    log(`\\Redgit: failed to load wasm-git: ${getMsg(e)}\\End`);return;
  }
  let git;
  try{git=await initGit();}catch(e){log(`\\Redgit: failed to init wasm-git: ${getMsg(e)}\\End`);return;}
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
    const returnCode=git.callMain(gitArgs);
    if(typeof returnCode==="number" && returnCode!==0){failed=true;exitCode=returnCode;}
    if(isAsync){
      const deadline=Date.now()+120000;
      let lastTotal=stdoutCapture.lines.length+stderrCapture.lines.length;
      let stable=0;
      while(Date.now()<deadline){
        await new Promise(r=>setTimeout(r,250));
        const current=stdoutCapture.lines.length+stderrCapture.lines.length;
        if(current===lastTotal)stable++;else{stable=0;lastTotal=current;}
        let workingTreeReady=false;
        if(gitArgs[0]==="clone"){
          try{
            const workingTree=FS.readdir("/work/"+gitArgs[2]).filter(x=>x!=="."&&x!=="..");
            workingTreeReady=workingTree.some(x=>x!==".git");
          }catch{}
        }
        if(workingTreeReady&&stable>=2)break;
        if(!workingTreeReady&&stable>=4)break;
      }
      const renderTerminal=(lines)=>{
        const out=[];let current='';
        for(const raw of lines){
          for(const char of String(raw)){
            if(char==='\r')current='';
            else if(char==='\n'){if(current.trim()!=='')out.push(current);current='';}
            else current+=char;
          }
          if(current.trim()!==''){out.push(current);current='';}
        }
        if(current.trim()!=='')out.push(current);
        return out;
      };
      for(const raw of [...stdoutCapture.lines,...stderrCapture.lines]){
        const netMatch=String(raw).match(/net\s+\d+%\s*\(\s*(\d+)\s*kb/);
        if(netMatch)lastNetKb=parseInt(netMatch[1],10);
      }
      const cleanLines=renderTerminal([...stdoutCapture.lines,...stderrCapture.lines]);
      const filtered=[];
      let totalN=null;
      for(const line of cleanLines){
        const normalizedLine=normalizeChunk(line.trim());
        if(/^Resolving deltas 0\/0$/.test(normalizedLine))continue;
        if(/net\s+\d+%/.test(normalizedLine)){
          const netMatch=normalizedLine.match(/net\s+\d+%\s*\(\s*(\d+)\s*kb/);
          if(netMatch)lastNetKb=parseInt(netMatch[1],10);
          continue;
        }
        const isIntermediateCounting=/Counting objects:/.test(normalizedLine)&&!/done\./.test(normalizedLine);
        const isIntermediateCompressing=/Compressing objects:/.test(normalizedLine)&&!/done\./.test(normalizedLine);
        const resolvingDeltasMatch=normalizedLine.match(/^Resolving deltas (\d+)\/(\d+)$/);
        const isIntermediateResolving=!!resolvingDeltasMatch&&resolvingDeltasMatch[1]!==resolvingDeltasMatch[2];
        if(isIntermediateCounting||isIntermediateCompressing||isIntermediateResolving)continue;
        if(/\bTotal\b/.test(normalizedLine)){
          filtered.push(normalizedLine);
          const tm=normalizedLine.match(/Total (\d+)/);
          if(tm){
            totalN=tm[1];
            const mb=lastNetKb?(lastNetKb/1024).toFixed(2):null;
            const recv=mb?`Receiving objects: 100% (${totalN}/${totalN}), ${mb} MiB, done.`:`Receiving objects: 100% (${totalN}/${totalN}), done.`;
            filtered.push(recv);
          }
          continue;
        }
        if(resolvingDeltasMatch&&resolvingDeltasMatch[1]===resolvingDeltasMatch[2]){filtered.push(`Resolving deltas: 100% (${resolvingDeltasMatch[1]}/${resolvingDeltasMatch[2]}), done.`);continue;}
        filtered.push(transformChunk(normalizedLine));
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
  try{await pullDir(FS,"/work",rootUuidPath);}catch(e){log(`\\Redgit: pull failed: ${getMsg(e)}\\End`);}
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