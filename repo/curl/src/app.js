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
  const queue=[...args];
  while(queue.length){
    const currentArg=queue.shift();
    //expand combined short flags: -sL => -s -L
    if(/^-[a-zA-Z]{2,}$/.test(currentArg)){queue.unshift(...currentArg.slice(1).split("").map(c=>"-"+c));continue}
    switch(currentArg){
      case"-X":case"--request":method=queue.shift();break;
      case"-H":case"--header":{
        const header=queue.shift()??"";
        const indexOfColon=header.indexOf(":");
        if(indexOfColon>0)headers[header.slice(0,indexOfColon).trim()]=header.slice(indexOfColon+1).trim();
      break}
      case"-d":case"--data":case"--data-raw":body=(body===undefined?"":body+"&")+(queue.shift()??"");break;
      case"-u":case"--user":user=queue.shift();break;
      case"-A":case"--user-agent":headers["User-Agent"]=queue.shift()??"";break;
      case"-o":case"--output":out=queue.shift();break;
      case"-i":case"--include":include=true;break;
      case"-I":case"--head":head=true;break;
      case"-L":case"--location":follow=true;break;
      case"-s":case"--silent":break;
      default:
        if(currentArg.startsWith("-"))fail("InvalidArgumentsError",`unknown option: ${currentArg}`);
        url=currentArg;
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
  if(body!==undefined&&!Object.keys(headers).some(key=>key.toLowerCase()==="content-type"))
    headers["Content-Type"]="application/x-www-form-urlencoded";
  const finalMethod=head?"HEAD":method??(body!==undefined?"POST":"GET");
  const cwd=mods.getNamesFromUuids(dirTree);
  const response=await libcurl.fetch(url,{
    method:finalMethod,
    headers,
    body:head?undefined:body,
    redirect:follow?"follow":"manual",
    signal,
  });
  const text=head?"":await response.text();
  const lines=[];
  if(include||head){
    lines.push(`HTTP ${response.status} ${response.statusText}`.trim());
    response.headers.forEach((value,key)=>lines.push(`${key}: ${value}`));
    lines.push("");
  }
  if(out){
    const path=parsePath(out,cwd);
    const full=path.at(-1);
    const dotIndex=full.lastIndexOf(".");
    const[name,type]=dotIndex>0?[full.slice(0,dotIndex),full.slice(dotIndex+1)]:[full,"txt"];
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
  lines.forEach(logs=>log(logs));
}