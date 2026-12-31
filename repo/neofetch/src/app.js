//neofetch v2 in js
const v=mbshBridge.vars??{};
const user=v.USER??"administrator";
const host=v.HOSTNAME??"localhost";
const shell=v.SHELL??"mbsh";
const seconds=Number(v.SECONDS??0);
const os=v.OS??"Beansite Experimental Project 9.0";
const kernel=v.KERNEL??"9.14-zen";
const packages=v.PACKAGES??"122";
const de=v.DE??"Beansite Test Gui";
const cpu=v.CPU??"Intel Celeron N4020 (2) @ 2.800GHz";
const memory=v.MEMORY??"3805";
const ramusage=Math.floor(Math.random()*Number(memory))+1;
const formatMs=(ms)=>`${String(Math.floor(ms / 3600000)).padStart(2, '0')} hours, ${String(Math.floor((ms % 3600000) / 60000)).padStart(2, '0')} minutes`;
mbshBridge.console.log(`         \\Red%%%%%\\End       \\Cyan${user}\\End@\\Cyan${host}\\End`);
mbshBridge.console.log("        \\Red% %%%%%\\End      ----------------------");
mbshBridge.console.log(`  \\Cyan%%%%%%\\End\\Red%% %%%%%\\End     \\CyanOS: \\End${os}`);
mbshBridge.console.log(` \\Cyan%%%%% %%\\End\\Red%%%%%%%%\\End    \\CyanHost: \\EndWeb`);
mbshBridge.console.log(`\\Cyan%%%%% %%\\End  \\Red%%%%%%%\\End    \\CyanKernel: \\End${kernel}`);
mbshBridge.console.log(`\\Cyan%%%%%%\\End    \\Red%%%%%%\\End     \\CyanUptime: \\End${formatMs(seconds*1000)}`);
mbshBridge.console.log(`\\Cyan%%%%%%\\End \\Green%%%%\\End\\Red%%%%\\End      \\CyanPackages: \\End${packages} (bpkg)`);
mbshBridge.console.log(`  \\Cyan%%%\\End \\Green%   %%%%%%%\\End    \\CyanShell: \\End${shell}`);
mbshBridge.console.log(`      \\Green%    %%    %\\End   \\CyanDE: \\End${de}`);
mbshBridge.console.log(`      \\Green%%%       %\\End    \\CyanCPU: \\End${cpu}`);
mbshBridge.console.log(`        \\Green%%%%%%%%\\End     \\CyanMemory: \\End${String(ramusage)}MiB / ${memory}MiB\n`);
mbshBridge.console.log(" ".repeat(21)
  +"\\bgBrightGray   \\End"
  +"\\bgBlack   \\End"
  +"\\bgRed   \\End"
  +"\\bgOrange   \\End"
  +"\\bgYellow   \\End"
  +"\\bgGreen   \\End"
  +"\\bgCyan   \\End"
  +"\\bgBlue   \\End"
  +"\\bgMagenta   \\End"
);
mbshBridge.console.log(" ".repeat(21)
  +"\\bgWhite   \\End"
  +"\\bgBrightBlack   \\End"
  +"\\bgBrightRed   \\End"
  +"\\bgBrightOrange   \\End"
  +"\\bgBrightYellow   \\End"
  +"\\bgBrightGreen   \\End"
  +"\\bgBrightCyan   \\End"
  +"\\bgBrightBlue   \\End"
  +"\\bgBrightMagenta   \\End"
);