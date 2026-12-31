const defaultSource="https://raw.githubusercontent.com/Beansite-Dev/bpkg/main/repo/pkglist.json";
const verNum=pkg.version;
const cfgDir=[".config","bpkg"];
const barWidth=20;
const barSymbols={fill:"█",empty:"░"};//█░ or #-
const barWrapperSymbols={start:"║",end:"║"};// [] or ||
const circleIcon=["◢","◣","◤","◥"];
const failIcon="✗";
const throttleMs=50;
const statusColors={ok:"Green",warn:"Yellow",info:"Cyan",dim:"Gray",bad:"Red"};
const aliases={i:"install",u:"update",r:"remove",h:"help",v:"version",l:"list",q:"list",query:"list"};
const listOps=["--notinstalled","--installed","--all","help"];
const{mods,cwd}=mbshBridge;
const{parsePath,parseLog}=mbshBridge.lib;
const{setLogs}=mbshBridge;
const hasLive=typeof setLogs==="function";
const paint=(color,str)=>`\\${color}${str}\\End`;
const log=(msg)=>mbshBridge.console.log(msg);
const err=(msg)=>log(`\\n\\bgBlack\\RedError:\\End ${msg}`);
const warn=(msg)=>log(paint(statusColors.warn,msg));
const getMsg=(inputStr)=>inputStr instanceof Error?inputStr.message:String(inputStr);
const versionNum=(verArr)=>verArr.join(".");
const versionChecker=(a,b)=>{
  for(let i=0;i<Math.max(a.length,b.length);i++){
    const d=(a[i]??0)-(b[i]??0);
    if(d)return d;
  }
  return 0;
};
// const formatBytes=(n)=>n<1024?`${n} B`:n<1048576?`${(n/1024).toFixed(1)} KB`:`${(n/1048576).toFixed(1)} MB`;
const formatBytes=(n)=>{
  switch(true){
    case n<0: err("invalid negative file size")
    case n<1024: return `${n} B`;
    case n<1024**2: return `${(n/1024).toFixed(1)} KiB`;
    default: return `${(n/1024**3).toFixed(1)} GiB`;
  }
}
const shortenName=(url)=>new URL(url).pathname.split("/").filter(Boolean).slice(-2).join("/");
const decode=(b)=>new TextDecoder().decode(b);
const concat=(chunks,len)=>{
  const out=new Uint8Array(len);
  let o=0;
  for(const c of chunks){
    out.set(c,o);
    o+=c.length;
  }
  return out;
};

const isDir=(n)=>!!n.metadata.typeof.directory;
const fileMetadata=(executable=false)=>{
  const now=new Date();
  return{
    access:{read:{administrators:true,users:true,guests:true},write:{administrators:true,users:false,guests:false}},
    date:{created:now,modified:now,accessed:now},
    originalCreator:"bpkg",
    typeof:{system:false,directory:false,executable},
  };
};
const dirMetadata=()=>({...fileMetadata(),originalCreator:"bpkg",typeof:{system:false,directory:true,executable:false}});
const split=(fsObjectName)=>{
  const dot=fsObjectName.lastIndexOf(".");
  return dot>0?{name:fsObjectName.slice(0,dot),type:fsObjectName.slice(dot+1)}:{name:fsObjectName,type:""};
};
const findFile=(dir,fileName)=>{
  const{name,type}=split(fileName);
  return Object.entries(mods.getDirectoryContents(dir).data).find(([,fsObject])=>!isDir(fsObject)&&fsObject.name===name&&fsObject.type===type)?.[0];
};
const ensureDir=(names)=>{
  const uuids=[];
  for(const name of names){
    const hit=Object.entries(mods.getDirectoryContents(uuids).data).find(([,fsObject])=>isDir(fsObject)&&fsObject.name===name);
    uuids.push(hit?hit[0]:mods.createDirectory(uuids,{name,data:{},metadata:dirMetadata()}));
  }
  return uuids;
};
const readJson=(n,fallback)=>{
  try{
    const dir=mods.getUuidsFromDirectoryNames(cfgDir);
    const id=findFile(dir,n);
    return id?JSON.parse(mods.getFilesystemObjectInfo(dir,id).data):fallback;
  }catch{return fallback;}
};
const writeDb=(db)=>{
  const dir=ensureDir(cfgDir);
  const id=findFile(dir,"packages.json");
  const data=JSON.stringify(db,null,2);
  id?mods.modifyFilesystemObjectAttributes(dir,id,{data}):mods.createFile(dir,{name:"packages",type:"json",data,metadata:fileMetadata()});
};
const save=(db)=>{
  try{writeDb(db);}
  catch(e){err(`could not save packages.json: ${getMsg(e)}`);}
};
const removeFiles=(paths)=>{
  for(const path of paths){
    const parts=parsePath(path,cwd);
    const name=parts.pop();
    try{
      const dir=mods.getUuidsFromDirectoryNames(parts);
      const id=findFile(dir,name);
      if(id)mods.deleteFilesystemObject(dir,id);
    }catch{}
  }
};
const fresh=(url)=>{
  url=new URL(url);
  if(url.hostname==="raw.githubusercontent.com")url.searchParams.set("t",Date.now());
  return url.href;
};
const barSegments=(label,got,total,state)=>{
  const ratio=state==="done"?1:total?Math.min(got/total,1):0;
  const fill=Math.round(ratio*barWidth);
  const pct=total||state==="done"?`${Math.round(ratio*100)}% `:"";
  const info=state==="fail"?"failed":`${pct}${formatBytes(got)}`;
  return[
    {text:`${label} ${barWrapperSymbols.start}`,color:statusColors.dim},
    {text:barSymbols.fill.repeat(fill),color:state==="fail"?statusColors.bad:statusColors.ok},
    {text:barSymbols.empty.repeat(barWidth-fill),color:statusColors.dim},
    {text:barWrapperSymbols.end,color:statusColors.dim},
    {text:` ${info}`,color:state==="done"?statusColors.ok:statusColors.info},
  ].filter(x=>x.text);
};
const barText=(...barInfo)=>barSegments(...barInfo).map(s=>paint(s.color,s.text)).join("");
const barParts=(...barInfo)=>{
  const formattedText=parseLog(barText(...barInfo));
  return Array.isArray(formattedText)?formattedText:[formattedText];
};
const makeBar=(label)=>{
  if(!hasLive)return(got,total,state)=>{if(state!=="run")log(barText(label,got,total,state));};
  const first=barParts(label,0,0,"run");
  let parts=first;
  let last=0;
  setLogs(logs=>[...logs,...first,{t:"nl"}]);
  return(got,total,state)=>{
    const now=Date.now();
    if(state==="run"&&now-last<throttleMs)return;
    last=now;
    const prev=parts;
    if(state!=="run"){
      setLogs(logs=>{
        const i=logs.indexOf(prev[0]);
        if(i<0)return logs;
        const nl=logs[i+prev.length]?.t==="nl"?1:0;
        return[...logs.slice(0,i),...logs.slice(i+prev.length+nl)];
      });
      log(barText(label,got,total,state));
      return;
    }
    const next=barParts(label,got,total,state);
    parts=next;
    setLogs(logs=>{
      const i=logs.indexOf(prev[0]);
      return i<0?logs:[...logs.slice(0,i),...next,...logs.slice(i+prev.length)];
    });
  };
};
const makeCircle=(label)=>{
  let parts=null;
  let idx=0;
  let last=0;
  let started=false;
  if(!hasLive){
    return(state)=>{
      if(!started){started=true;log(`${paint(statusColors.info,circleIcon[0])} ${label}`);}
      if(state==="fail")log(`${paint(statusColors.bad,failIcon)} ${label}`);
    };
  }
  parts=parseLog(`${paint(statusColors.info,circleIcon[0])} ${label}`);
  if(!Array.isArray(parts))parts=[parts];
  setLogs(logs=>[...logs,...parts,{t:"nl"}]);
  return(state)=>{
    const now=Date.now();
    const prev=parts;
    if(state!=="run"){
      setLogs(logs=>{
        const previousIndex=logs.indexOf(prev[0]);
        if(previousIndex<0)return logs;
        const nl=logs[previousIndex+prev.length]?.t==="nl"?1:0;
        return[...logs.slice(0,previousIndex),...logs.slice(previousIndex+prev.length+nl)];
      });
      if(state==="fail")log(`${paint(statusColors.bad,failIcon)} ${label}`);
      return;
    }
    if(now-last<throttleMs)return;
    last=now;
    idx=(idx+1)%circleIcon.length;
    const next=parseLog(`${paint(statusColors.info,circleIcon[idx])} ${label}`);
    const nextArr=Array.isArray(next)?next:[next];
    parts=nextArr;
    setLogs(logs=>{
      const previousIndex=logs.indexOf(prev[0]);
      return previousIndex<0?logs:[...logs.slice(0,previousIndex),...nextArr,...logs.slice(previousIndex+prev.length)];
    });
  };
};
const fetchBytes=async(url)=>{
  const update=makeBar(shortenName(url));
  let got=0;
  let total=0;
  try{
    const res=await fetch(fresh(url),{cache:"no-store"});
    if(!res.ok)throw new Error(`${res.status} ${res.statusText} @ ${url}`);
    total=Number(res.headers.get("content-length"))||0;
    const reader=res.body?.getReader();
    if(!reader){
      const buf=new Uint8Array(await res.arrayBuffer());
      update(buf.length,buf.length,"done");
      return buf;
    }
    const chunks=[];
    while(true){
      const{done,value}=await reader.read();
      if(done)break;
      chunks.push(value);
      got+=value.length;
      update(got,total,"run");
    }
    update(got,total,"done");
    return concat(chunks,got);
  }catch(e){
    update(got,total,"fail");
    throw e;
  }
};
const getJson=async(url)=>JSON.parse(decode(await fetchBytes(url)));
const getText=async(url)=>decode(await fetchBytes(url));
const loadPkgs=async()=>{
  const saved=readJson("sources.json",[]);
  const sources=Array.isArray(saved)?saved.filter(s=>typeof s==="string"&&s):[];
  const out=[];
  if(!sources.length){
    warn("no sources found in /.config/bpkg/sources.json, using default");
    sources.push(defaultSource);
  }
  const updateCircle=makeCircle("fetching package lists...");
  updateCircle("run");
  for(const source of sources){
    updateCircle("run");
    log(`source ${paint(statusColors.info,source)}`);
    try{
      const data=await getJson(source);
      const items=await Promise.all(data.pkgs.map(async url=>{
        try{
          const target=new URL(url,source).href;
          const pkg=await getJson(target);
          return{source,path:url,target,pkg};
        }catch(e){
          warn(`skipping ${url}: ${getMsg(e)}`);
        }
      }));
      out.push(...items.filter(Boolean));
    }catch(e){
      err(`could not load source ${source}: ${getMsg(e)}`);
    }
  }
  updateCircle("done");
  return out;
};
const download=({pkg,target})=>Promise.all(pkg.bundledFiles.map(async f=>{
  const data=await getText(new URL(f.src,target).href);
  const {type}=split(f.name);
  if(type!=="js")return{f,data};
  const pkgData={...pkg,versionNumber:Array.isArray(pkg.version)?pkg.version.join("."):String(pkg.version??"")};
  return{f,data:`const pkg=${JSON.stringify(pkgData)};\n${data}`};
}));
let bpkgOpLock=Promise.resolve();
const withBpkgLock=async(fn)=>{const prev=bpkgOpLock;let release;bpkgOpLock=new Promise(res=>{release=res;});await prev;try{return await fn();}finally{release();}};
const install=async(entry,db,old)=>{
  const{pkg,path,source}=entry;
  const files=await download(entry);
  const written=[];
  const created=[];
  try{
    for(const{f: file,data}of files){
      const dest=parsePath(file.destination,cwd);
      const{name,type}=split(file.name);
      const dir=ensureDir(dest);
      const existing=findFile(dir,file.name);
      if(existing){
        mods.modifyFilesystemObjectAttributes(dir,existing,{data,metadata:fileMetadata(dest[0]==="bin")});
      }else{
        mods.createFile(dir,{name,type,data,metadata:fileMetadata(dest[0]==="bin")});
        created.push(`/${[...dest,file.name].join("/")}`);
      }
      written.push(`/${[...dest,file.name].join("/")}`);
    }
  }catch(e){
    removeFiles(created);
    if(old)delete db[pkg.name];
    throw e;
  }
  if(old&&Array.isArray(old.installedFiles)){
    const keep=new Set(written);
    removeFiles(old.installedFiles.filter(file=>!keep.has(file)));
  }
  db[pkg.name]={...pkg,source,path,installedFiles:written};
};

const pkgNameFromPath=(path)=>path.split("/")[1];
const printBanner=()=>{
  log(`\\n\\n`+paint("BrightMagenta","          :##%%%=   "));
  log(paint("BrightMagenta","         *###%%%%%+ "));
  log(paint("BrightMagenta","       :+####%%%%%@-"));
  log(`${paint("BrightMagenta","      =.-####%%%%%@=")}  ------`);
  log(`${paint("BrightMagenta","   .+*+*#####%%%%%%:")}  Bpkg v${verNum.join(".")}`);
  log(`${paint("BrightMagenta"," .+*****#####%%%%%- ")}  Copyright (c) 2025-2026 Beansite Dev Group`);
  log(`${paint("BrightMagenta",".++*****#####%%%%:  ")}  ------`);
  log(paint("BrightMagenta","-++*****#####%%=    "));
  log(paint("BrightMagenta",".++*****#####-      "));
  log(paint("BrightMagenta","  .+****#*-         "));
};
const cmdHelp=()=>log("Available operations:\\n  - install *package* (alias i)\\n  - update *package* (alias u)\\n  - remove *package* (alias r)\\n  - version *package* (alias v)\\n  - --version\\n  - list *operation* (alias q/l)");
const cmdInstall=async(op,args)=>{
  const force=args.includes("--force");
  const reqs=args.filter(arg=>!arg.startsWith("--"));
  const db=readJson("packages.json",{});
  const names=reqs.length?reqs:op==="update"?Object.keys(db):[];
  if(!names.length){
    err(op==="update"?"no packages installed":"no packages specified");
    return;
  }
  const pkgs=await loadPkgs();
  log(paint(statusColors.ok,"synced"));
  const pick=(name,old)=>pkgs.find(pkg=>pkg.pkg.name===name&&pkg.source===old?.source)??pkgs.find(pkg=>pkg.pkg.name===name);
  const missing=names.filter(pkg=>!pick(pkg,db[pkg]));
  if(missing.length){
    err(`package${missing.length>1?"s":""} not found: ${missing.join(", ")}`);
    return;
  }
  for(const name of names){
    const old=db[name];
    const entry=pick(name,old);
    const version=entry.pkg.version;
    if(op==="update"&&!old){
      err(`${name} is not installed`);
      continue;
    }
    log(paint(statusColors.dim,`${name}: installed ${old?versionNum(old.version):"none"}, available ${versionNum(version)} (${entry.source})`));
    if(old&&!force&&versionChecker(version,old.version)<=0){
      log(`${paint(statusColors.info,`${name}@${versionNum(old.version)}`)} is up to date`);
      continue;
    }
    try{
      await install(entry,db,old);
      log(old?`${paint(statusColors.ok,"Updated")} ${paint(statusColors.info,name)} ${versionNum(old.version)} -> ${paint(statusColors.ok,versionNum(version))}`:
      `${paint(statusColors.ok,"Installed")} ${paint(statusColors.info,`${name}@${versionNum(version)}`)}`);
    }catch(e){err(`failed to install ${name}: ${getMsg(e)}`);}
  }
  save(db);
};
const cmdRemove=(args)=>{
  const db=readJson("packages.json",{});
  if(!args.length){
    err("no packages specified");
    return;
  }
  let changed=false;
  for(const arg of args){
    const old=db[arg];
    if(!old){
      err(`${arg} is not installed`);
      continue;
    }
    removeFiles(old.installedFiles);
    delete db[arg];
    changed=true;
    log(`${paint(statusColors.ok,"Removed")} ${paint(statusColors.info,`${arg}@${versionNum(old.version)}`)}`);
  }
  if(changed)save(db);
};
const cmdVersion=(args)=>{
  //installed versions come from /.config/bpkg/packages.json
  const db=readJson("packages.json",{});
  if(!args.length){
    err("no package specified");
    return;
  }
  for(const arg of args){
    const info=db[arg];
    if(!info){
      err(`Package ${arg} is not installed`);
      continue;
    }
    log(paint(statusColors.info,`${arg}@${versionNum(info.version)}`));
  }
};
const cmdList=async(args)=>{
  if(!args.length){
    log("Available operations");
    for(const listOp of listOps)log(listOp);
    return;
  }
  const bad=args.find(n=>!listOps.includes(n));
  if(bad){
    err(`bpkg: Invalid Operation ${bad}`);
    return;
  }
  if(args.includes("help")){
    log(paint(statusColors.info,"--all"));
    log("  Lists all packages available on the bpkg database");
    log(paint(statusColors.info,"--installed"));
    log("  Lists any packages that the user has installed");
    log(paint(statusColors.info,"--notinstalled"));
    log("  Lists any packages on the bpkg database that are not installed");
    return;
  }
  const installedPkgs=readJson("packages.json",{});
  if(args.includes("--installed")){
    log("Installed Packages:");
    for(const pkg in installedPkgs)log(paint(statusColors.info,`${pkg}@${versionNum(installedPkgs[pkg].version)}`));
  }
  if(!args.includes("--all")&&!args.includes("--notinstalled"))return;
  const data=await getJson(defaultSource);
  const names=data.pkgs.map(pkgNameFromPath);
  if(args.includes("--all")){
    log("All Packages:");
    for(const name of names)log(paint(statusColors.info,name));
  }
  if(args.includes("--notinstalled")){
    log("Not Installed Packages:");
    for(const name of names)if(!installedPkgs[name])log(paint(statusColors.info,name));
  }
};
const commands={
  install:args=>withBpkgLock(()=>cmdInstall("install",args)),
  update:args=>withBpkgLock(()=>cmdInstall("update",args)),
  remove:args=>withBpkgLock(()=>cmdRemove(args)),
  version:cmdVersion,
  list:cmdList,
  help:cmdHelp,
};
const main=async()=>{
  const raw=mbshBridge.args[1];
  if(!raw){
    err("no operation specified (run \"bpkg help\" for help)");
    return;
  }
  const op=Object.hasOwn(aliases,raw)?aliases[raw]:raw;
  const args=mbshBridge.args.slice(2);
  if(Object.hasOwn(commands,op))return commands[op](args);
  if(mbshBridge.args.includes("--version"))return printBanner();
  err(`unknown operation: ${op}`);
};
main().catch(mbshBridge.console.error);