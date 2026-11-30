const appScript=`//neofetch v2 in js
mbshBridge.console.log("         \\Red%%%%%\\End       \\Cyanadminstrator\\End@\\Cyanlocalhost\\End\\n");
mbshBridge.console.log("        \\Red% %%%%%\\End      ----------------------\\n");
mbshBridge.console.log("  \\Cyan%%%%%%\\End\\Red%% %%%%%\\End     \\CyanOS: \\EndBeansite Experimental Project 9.0\\n");
mbshBridge.console.log(" \\Cyan%%%%% %%\\End\\Red%%%%%%%%\\End    \\CyanHost: \\EndWeb\\n");
mbshBridge.console.log("\\Cyan%%%%% %%\\End  \\Red%%%%%%%\\End    \\CyanKernal: \\End9.14-zen\\n");
mbshBridge.console.log(\`\\Cyan%%%%%%\\End    \\Red%%%%%%\\End     \\CyanUptime: \\End\${formatMs(performance.now())}\\n\`);
mbshBridge.console.log("\\Cyan%%%%%%\\End \\Green%%%%\\End\\Red%%%%\\End      \\CyanPackages: \\End122 (bpkg)\\n");
mbshBridge.console.log("  \\Cyan%%%\\End \\Green%   %%%%%%%\\End    \\CyanShell: \\EndMbsh 7.2\\n");
mbshBridge.console.log("      \\Green%    %%    %\\End   \\CyanDE: \\EndBeansite Test Gui\\n");
mbshBridge.console.log("      \\Green%%%       %\\End    \\CyanCPU: \\EndIntel Celeron N4020 (2) @ 2.800GHz\\n");
mbshBridge.console.log("        \\Green%%%%%%%%\\End     \\CyanMemory: \\End2058MiB / 3805MiB\\n");
mbshBridge.console.log("\\n");
mbshBridge.console.log(" ".repeat(21)});
mbshBridge.console.log("\\bgBrightGray   \\End");
mbshBridge.console.log("\\bgBlack   \\End");
mbshBridge.console.log("\\bgRed   \\End");
mbshBridge.console.log("\\bgOrange   \\End");
mbshBridge.console.log("\\bgYellow   \\End");
mbshBridge.console.log("\\bgGreen   \\End");
mbshBridge.console.log("\\bgCyan   \\End");
mbshBridge.console.log("\\bgBlue   \\End");
mbshBridge.console.log("\\bgMagenta   \\End");
mbshBridge.console.log("\\n");
mbshBridge.console.log(" ".repeat(21)});
mbshBridge.console.log("\\bgWhite   \\End");
mbshBridge.console.log("\\bgBrightBlack   \\End");
mbshBridge.console.log("\\bgBrightRed   \\End");
mbshBridge.console.log("\\bgBrightOrange   \\End");
mbshBridge.console.log("\\bgBrightYellow   \\End");
mbshBridge.console.log("\\bgBrightGreen   \\End");
mbshBridge.console.log("\\bgBrightCyan   \\End");
mbshBridge.console.log("\\bgBrightBlue   \\End");
mbshBridge.console.log("\\bgBrightMagenta   \\End");
`;
const app={
  name:"neofetch",
  type:"js",
  data:appScript,
  metadata:{
    access:{
      read:{
        administrators:true,
        users:true,
        guests:false,
      },
      write:{
        administrators:true,
        users:false,
        guests:false,
      },
    },
    date:{
      created:new Date(),
      modified:new Date(),
      accessed:new Date(),
    },
    originalCreator:"root",
    typeof:{
      system:false,
      directory:false,
      executable:true,
    }
  },
};
return app;