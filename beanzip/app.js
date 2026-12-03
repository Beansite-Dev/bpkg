import SevenZip from 'https://cdn.jsdelivr.net/npm/7z-wasm@1.2.0/7zz.es6.js';
(async()=>{
  const z=await SevenZip();
  mbshBridge.console.log("loaded 7zip...");
})();