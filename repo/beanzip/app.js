const{mods,dirTree}=mbshBridge;
const{parsePath}=mbshBridge.lib;
const getDirTreeNames=()=>{try{return mods.getNamesFromUuids([...(dirTree??[])])}catch{return[]}}
const statusColors={ok:"Green",warn:"Yellow",info:"Cyan",dim:"Gray"};
const paint=(clr,s)=>`\\${clr}${s}\\End`;
const log=(msg)=>mbshBridge.console.log(msg);
const err=(msg)=>log(`\\n\\bgBlack\\RedError:\\End ${msg}`);
const warn=(msg)=>log(paint(statusColors.warn,msg));
const getMsg=(inputStr)=>inputStr instanceof Error?inputStr.message:String(inputStr);
const replaceBackslashes=(str)=>String(str).replace(/\\/g,"/");
const isDir=(inputFsObject)=>!!inputFsObject.metadata.typeof.directory;
const fileMetadata=(date)=>{ //returns metadata object after checking if date is valid
  if(!(date instanceof Date)||isNaN(date)) date=new Date();
  return{
    access:{read:{administrators:true,users:true,guests:true},write:{administrators:true,users:false,guests:false}},
    date:{created:date,modified:date,accessed:date},
    originalCreator:"7z",
    typeof:{system:false,directory:false,executable:false},
  };
};
const dirMetadata=(date)=>({...fileMetadata(date),originalCreator:"root",typeof:{system:false,directory:true,executable:false}});
const split=(FsObjectName)=>{ //returns object {name,type}
  const dot=FsObjectName.lastIndexOf(".");
  return dot>0?{name:FsObjectName.slice(0,dot),type:FsObjectName.slice(dot+1)}:{name:FsObjectName,type:""};
};
const findFile=(dir,fileName)=>{
  const{name,type}=split(fileName);
  return Object.entries(mods.getDirectoryContents(dir).data).find(([,fsObject])=>!isDir(fsObject)&&fsObject.name===name&&fsObject.type===type)?.[0];
};
const ensureDir=(names,date)=>{
  const uuids=[];
  for(const name of names){
    const hit=Object.entries(mods.getDirectoryContents(uuids).data).find(([,fsObject])=>isDir(fsObject)&&fsObject.name===name);
    uuids.push(hit?hit[0]:mods.createDirectory(uuids,{name,data:{},metadata:dirMetadata(date)}));
  }
  return uuids;
};
const mimes={
  //photo
  png:"image/png",jpg:"image/jpeg",jpeg:"image/jpeg",gif:"image/gif",webp:"image/webp",bmp:"image/bmp",ico:"image/x-icon",svg:"image/svg+xml",
  //audio
  mp3:"audio/mpeg",wav:"audio/wav",ogg:"audio/ogg",
  //video
  mp4:"video/mp4",webm:"video/webm",
  //other
  pdf:"application/pdf",zip:"application/zip",woff:"font/woff",woff2:"font/woff2",ttf:"font/ttf",otf:"font/otf",
};
const mimeOf=(fileFormat)=>mimes[String(fileFormat||"").toLowerCase()]||"application/octet-stream";
const parseData=(rawData,type)=>{
  if(!rawData.includes(0))try{return new TextDecoder("utf-8",{fatal:true}).decode(rawData)}catch{}
  return new Blob([rawData],{type:mimeOf(type)});
};
const readArchive=async(inputPath)=>{
  const parts=parsePath(inputPath,getDirTreeNames()),fileName=parts.pop(),dir=mods.getUuidsFromDirectoryNames(parts),id=findFile(dir,fileName);
  if(!id)throw new Error(`${inputPath}: no such file`);
  const fileContents=mods.getFilesystemObjectInfo(dir,id).data;
  if(!(fileContents instanceof Blob))throw new Error(`${inputPath}: file data is stored as text, expected a Blob`);
  return{fileName,rawBytes:new Uint8Array(await fileContents.arrayBuffer())};
};
(async()=>{
  let args=mbshBridge.args.slice(1);
  const flags=args.filter(arg=>arg.startsWith("-"));
  args=args.filter(arg=>!arg.startsWith("-"));
  const here=flags.includes("-h")||flags.includes("--here");
  const yes=flags.includes("-y"),outFlag=flags.find(flag=>flag.startsWith("-o")&&flag.length>2);
  if(!args.length||args.includes("help")){log("Usage: beanzip <archive> [-o<dir>] [-h] [-y]\\n  -o<dir>  output directory (default: folder named after the archive)\\n  -h       extract into the current directory (no new folder)\\n  -y       overwrite existing files instead of skipping them\\n  -h       (--here) extract into current directory");return;}
  try{
    const{fileName,rawBytes}=await readArchive(args[0]);
    const dot=fileName.lastIndexOf("."),base=dot>0?fileName.slice(0,dot):fileName;
    const outParts=outFlag?parsePath(outFlag.slice(2),getDirTreeNames()):here?getDirTreeNames():[...getDirTreeNames(),base];
    log(paint(statusColors.info,"loading beanzip (7z wasm module)..."));
    const{default:sz}=await import("https://cdn.jsdelivr.net/npm/7z-wasm@1.2.0/7zz.es6.js");
    const SevenZip=await sz({print:l=>log(paint(statusColors.dim,replaceBackslashes(l))),printErr:l=>warn(replaceBackslashes(l))}),
      listExtractedTree=(vfsPath,relativePath=[])=>SevenZip.FS.readdir(vfsPath).filter(x=>x!=="."&&x!=="..").flatMap(entryName=>{
        const full=`${vfsPath}/${entryName}`,{mode,mtime}=SevenZip.FS.stat(full);
        relativePath.push(entryName);
        return SevenZip.FS.isDir(mode)?[{rel:entryName,dir:true,mtime},...listExtractedTree(full,relativePath)]:[{rel:entryName,dir:false,mtime,full}];
      });
    SevenZip.FS.writeFile(`/${fileName}`,rawBytes);
    const code=SevenZip.callMain(["x",`/${fileName}`,"-o/out","-y","-bd"]);
    if(code)throw new Error(`7z exited with code ${code}`);
    if(!SevenZip.FS.analyzePath("/out").exists)throw new Error("nothing was extracted");
    let files=0,dirs=0,skipped=0;
    for(const entry of listExtractedTree("/out")){
      const parts=[...outParts,...entry.rel];
      if(entry.dir){
        ensureDir(parts,entry.mtime);
        dirs++;
        continue;
      }
      const fname=parts[parts.length-1],dir=ensureDir(parts.slice(0,-1),entry.mtime),{name,type}=split(fname),id=findFile(dir,fname);
      if(id&&!yes){
        warn(`skipped existing file: /${parts.join("/")} (use -y to overwrite)`);
        skipped++;
        continue;
      }
      const data=parseData(SevenZip.FS.readFile(entry.full),type),metadata=fileMetadata(entry.mtime);
      id?mods.modifyFilesystemObjectAttributes(dir,id,{data,metadata}):mods.createFile(dir,{name,type,data,metadata});
      files++;
    }
    if(!here){
      const outUuids=ensureDir(outParts,new Date());
      if(outUuids.some((u,i)=>mods.getCurrentDirTree()[i]!==u))mods.enterDirectoryFromPath(outUuids);
    }
    log(`${paint(statusColors.ok,"Extracted")} ${files} file${files===1?"":"s"}, ${dirs} folder${dirs===1?"":"s"} to ${paint(statusColors.info,`/${outParts.join("/")}`)}${skipped?` (${skipped} skipped)`:""}`);
    if(!here)mods.enterParentDirectory();
  }catch(e){err(getMsg(e));}
})();