const{mods,dirTree}=mbshBridge,{parsePath}=mbshBridge.lib,
  cwd=(()=>{try{return mods.getNamesFromUuids([...(dirTree??[])])}catch{return[]}})(),
  col={ok:"Green",warn:"Yellow",info:"Cyan",dim:"Gray"},
  paint=(clr,s)=>`\\${clr}${s}\\End`,
  log=m=>mbshBridge.console.log(m),
  err=m=>log(`\\n\\bgBlack\\RedError:\\End ${m}`),
  warn=m=>log(paint(col.warn,m)),
  msg=e=>e instanceof Error?e.message:String(e),
  clean=s=>String(s).replace(/\\/g,"/"),
  isDir=n=>!!n.metadata.typeof.directory,
  fileMeta=(when)=>{
    const t=when instanceof Date&&!isNaN(when)?when:new Date();
    return{
      access:{read:{administrators:true,users:true,guests:true},write:{administrators:true,users:false,guests:false}},
      date:{created:t,modified:t,accessed:t},
      originalCreator:"7z",
      typeof:{system:false,directory:false,executable:false},
    };
  },
  dirMeta=when=>({...fileMeta(when),originalCreator:"root",typeof:{system:false,directory:true,executable:false}}),
  split=n=>{
    const dot=n.lastIndexOf(".");
    return dot>0?{name:n.slice(0,dot),type:n.slice(dot+1)}:{name:n,type:""};
  },
  findFile=(dir,n)=>{
    const{name,type}=split(n);
    return Object.entries(mods.getDirectoryContents(dir).data).find(([,v])=>!isDir(v)&&v.name===name&&v.type===type)?.[0];
  },
  ensureDir=(names,when)=>{
    const uuids=[];
    for(const name of names){
      const hit=Object.entries(mods.getDirectoryContents(uuids).data).find(([,v])=>isDir(v)&&v.name===name);
      uuids.push(hit?hit[0]:mods.createDirectory(uuids,{name,data:{},metadata:dirMeta(when)}));
    }
    return uuids;
  },
  mimes={
    png:"image/png",jpg:"image/jpeg",jpeg:"image/jpeg",gif:"image/gif",webp:"image/webp",bmp:"image/bmp",ico:"image/x-icon",svg:"image/svg+xml",
    mp3:"audio/mpeg",wav:"audio/wav",ogg:"audio/ogg",mp4:"video/mp4",webm:"video/webm",
    pdf:"application/pdf",zip:"application/zip",woff:"font/woff",woff2:"font/woff2",ttf:"font/ttf",otf:"font/otf",
  },
  mimeOf=t=>mimes[String(t||"").toLowerCase()]||"application/octet-stream",
  toData=(b,type)=>{
    if(!b.includes(0))try{return new TextDecoder("utf-8",{fatal:true}).decode(b)}catch{}
    return new Blob([b],{type:mimeOf(type)});
  },
  readArchive=async p=>{
    const parts=parsePath(p,cwd),n=parts.pop(),dir=mods.getUuidsFromDirectoryNames(parts),id=findFile(dir,n);
    if(!id)throw new Error(`${p}: no such file`);
    const d=mods.getFilesystemObjectInfo(dir,id).data;
    if(!(d instanceof Blob))throw new Error(`${p}: file data is stored as text, expected a Blob`);
    return{n,bytes:new Uint8Array(await d.arrayBuffer())};
  };
(async()=>{
  const rest=mbshBridge.args.slice(1),flags=rest.filter(a=>a.startsWith("-")),pos=rest.filter(a=>!a.startsWith("-")),
    yes=flags.includes("-y"),outFlag=flags.find(f=>f.startsWith("-o")&&f.length>2);
  if(!pos.length){
    log("Usage: beanzip <archive> [-o<dir>] [-y]\\n  -o<dir>  output directory (default: current directory)\\n  -y       overwrite existing files instead of skipping them");
    return;
  }
  try{
    const{n,bytes}=await readArchive(pos[0]),outParts=outFlag?parsePath(outFlag.slice(2),cwd):[...cwd];
    log(paint(col.info,"loading beanzip (7z wasm module)..."));
    const{default:SevenZip}=await import("https://cdn.jsdelivr.net/npm/7z-wasm@1.2.0/7zz.es6.js");
    const z=await SevenZip({print:l=>log(paint(col.dim,clean(l))),printErr:l=>warn(clean(l))}),
      walk=(p,rel=[])=>z.FS.readdir(p).filter(x=>x!=="."&&x!=="..").flatMap(x=>{
        const full=`${p}/${x}`,{mode,mtime}=z.FS.stat(full),r=[...rel,x];
        return z.FS.isDir(mode)?[{rel:r,dir:true,mtime},...walk(full,r)]:[{rel:r,dir:false,mtime,full}];
      });
    z.FS.writeFile(`/${n}`,bytes);
    const code=z.callMain(["x",`/${n}`,"-o/out","-y","-bd"]);
    if(code)throw new Error(`7z exited with code ${code}`);
    if(!z.FS.analyzePath("/out").exists)throw new Error("nothing was extracted");
    let files=0,dirs=0,skipped=0;
    for(const e of walk("/out")){
      const parts=[...outParts,...e.rel];
      if(e.dir){
        ensureDir(parts,e.mtime);
        dirs++;
        continue;
      }
      const fname=parts[parts.length-1],dir=ensureDir(parts.slice(0,-1),e.mtime),{name,type}=split(fname),id=findFile(dir,fname);
      if(id&&!yes){
        warn(`skipped existing file: /${parts.join("/")} (use -y to overwrite)`);
        skipped++;
        continue;
      }
      const data=toData(z.FS.readFile(e.full),type),metadata=fileMeta(e.mtime);
      id?mods.modifyFilesysteObjectAttributes(dir,id,{data,metadata}):mods.createFile(dir,{name,type,data,metadata});
      files++;
    }
    log(`${paint(col.ok,"Extracted")} ${files} file${files===1?"":"s"}, ${dirs} folder${dirs===1?"":"s"} to ${paint(col.info,`/${outParts.join("/")}`)}${skipped?` (${skipped} skipped)`:""}`);
  }catch(e){
    err(msg(e));
  }
})();