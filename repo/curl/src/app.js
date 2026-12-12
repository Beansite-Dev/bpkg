const{console:{log},mods,dirTree,lib:{parsePath},signal,args}=mbshBridge;
const fail=(x)=>log(`\\Red\\bgBlack${x}\\End`);
if(args.length<2)fail("curl: try 'curl --help' for more information");
else if(args[1]=="--help"||args[1]=="-h")log("Usage: curl [options...] <url>\\n\
 -d, --data <data>            Post data\\n\
 -f, --fail                   Fail fast with no output on HTTP errors\\n\
 -I, --head                   Show document info only\\n\
 -H, --header <header/@file>  Pass custom header(s) to server\\n\
 -o, --output <file>          Write to file instead of stdout\\n\
 -i, --show-headers           Show response headers in output\\n\
 -s, --silent                 Silent mode\\n\
 -u, --user <user:password>   Server user and password\\n\
 -A, --user-agent <name>      Send User-Agent <name> to server");
else{
  let url,method,body,out,user;
  let include=false,head=false,follow=false;
  const headers={};
  const q=[...args];
  while(q.length){
    const a=q.shift();
    //expand combined short flags: -sL => -s -L
    if(/^-[a-zA-Z]{2,}$/.test(a)){q.unshift(...a.slice(1).split("").map(c=>"-"+c));continue}
    switch(a){
      case"-X":case"--request":method=q.shift();break;
      case"-H":case"--header":{
        const s=q.shift()??"";
        const c=s.indexOf(":");
        if(c>0)headers[s.slice(0,c).trim()]=s.slice(c+1).trim();
      break}
      case"-d":case"--data":case"--data-raw":body=(body===undefined?"":body+"&")+(q.shift()??"");break;
      case"-u":case"--user":user=q.shift();break;
      case"-A":case"--user-agent":headers["User-Agent"]=q.shift()??"";break;
      case"-o":case"--output":out=q.shift();break;
      case"-i":case"--include":include=true;break;
      case"-I":case"--head":head=true;break;
      case"-L":case"--location":follow=true;break;
      case"-s":case"--silent":break;
      default:
        if(a.startsWith("-"))fail("InvalidArgumentsError",`unknown option: ${a}`);
        url=a;
    }
  }
  const libcurlModule=await import("https://cdn.jsdelivr.net/npm/libcurl.js@0.7.5/libcurl.mjs");
  const libcurl=libcurlModule.libcurl??libcurlModule.default??globalThis.libcurl;
  if(!libcurl)throw new Error("libcurl failed to load");
  if(!libcurl.ready){
    await libcurl.load_wasm("https://cdn.jsdelivr.net/npm/libcurl.js@0.7.5/libcurl.wasm");
    libcurl.set_websocket("wss://wisp.mercurywork.shop/");
  }
  if(!url)log("\\Red\\bgBlackInvalidArgumentsError: usage: curl [-X method] [-H header] [-d data] [-u user:pass] [-A agent] [-iILs] [-o file] url\\End");
  if(!/^[a-z]+:\/\//i.test(url))url=`https://${url}`;
  if(user)headers["Authorization"]=`Basic ${btoa(user)}`;
  if(body!==undefined&&!Object.keys(headers).some(k=>k.toLowerCase()==="content-type"))
    headers["Content-Type"]="application/x-www-form-urlencoded";
  const finalMethod=head?"HEAD":method??(body!==undefined?"POST":"GET");
  const cwd=mods.getNamesFromUuids(dirTree);
  const r=await libcurl.fetch(url,{
    method:finalMethod,
    headers,
    body:head?undefined:body,
    redirect:follow?"follow":"manual",
    signal,
  });
  const text=head?"":await r.text();
  const lines=[];
  if(include||head){
    lines.push(`HTTP ${r.status} ${r.statusText}`.trim());
    r.headers.forEach((v,k)=>lines.push(`${k}: ${v}`));
    lines.push("");
  }
  if(out){
    const path=parsePath(out,cwd);
    const full=path.at(-1);
    const i=full.lastIndexOf(".");
    const[name,type]=i>0?[full.slice(0,i),full.slice(i+1)]:[full,"txt"];
    mods.createFile(mods.getUuidsFromDirectoryNames(path.slice(0,-1)),{
      name,
      type,
      data:text,
      metadata:{
        access:{
          read:{administrators:true,users:true,guests:false},
          write:{administrators:true,users:false,guests:false},
        },
        date:{created:new Date(),modified:new Date(),accessed:new Date()},
        originalCreator:"administrator",
        typeof:{system:false,directory:false,executable:false},
      },
    });
  }else lines.push(...text.split("\n"));
  lines.forEach(l=>log(l));
}