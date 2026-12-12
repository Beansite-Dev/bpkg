//neofetch v2 in js
const pkgnum=122;
const wm="Beansite Test Gui";
const ramusage=Math.floor(Math.random()*3805)+1;
const formatMs=(ms)=>`${String(Math.floor(ms / 3600000)).padStart(2, '0')} hours, ${String(Math.floor((ms % 3600000) / 60000)).padStart(2, '0')} minutes`;
mbshBridge.console.log("         \\Red%%%%%\\End       \\Cyanadminstrator\\End@\\Cyanlocalhost\\End");
mbshBridge.console.log("        \\Red% %%%%%\\End      ----------------------");
mbshBridge.console.log("  \\Cyan%%%%%%\\End\\Red%% %%%%%\\End     \\CyanOS: \\EndBeansite Experimental Project 9.0");
mbshBridge.console.log(" \\Cyan%%%%% %%\\End\\Red%%%%%%%%\\End    \\CyanHost: \\EndWeb");
mbshBridge.console.log("\\Cyan%%%%% %%\\End  \\Red%%%%%%%\\End    \\CyanKernal: \\End9.14-zen");
mbshBridge.console.log(`\\Cyan%%%%%%\\End    \\Red%%%%%%\\End     \\CyanUptime: \\End${formatMs(performance.now())}`);
mbshBridge.console.log(`\\Cyan%%%%%%\\End \\Green%%%%\\End\\Red%%%%\\End      \\CyanPackages: \\End${String(pkgnum)} (bpkg)`);
mbshBridge.console.log("  \\Cyan%%%\\End \\Green%   %%%%%%%\\End    \\CyanShell: \\EndMbsh 7.2");
mbshBridge.console.log(`      \\Green%    %%    %\\End   \\CyanDE: \\End${wm}`);
mbshBridge.console.log("      \\Green%%%       %\\End    \\CyanCPU: \\EndIntel Celeron N4020 (2) @ 2.800GHz");
mbshBridge.console.log(`        \\Green%%%%%%%%\\End     \\CyanMemory: \\End${String(ramusage)}MiB / 3805MiB\n`);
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