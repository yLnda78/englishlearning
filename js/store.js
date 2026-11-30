/* Penyimpanan data (localStorage), backup, dan util dasar */
const $=(s,r=document)=>r.querySelector(s);
const $$=(s,r=document)=>[...r.querySelectorAll(s)];
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const today=()=>new Date().toLocaleDateString("sv-SE");
const COLS=["vocab","reading","listening","writing","speaking","exam"];

const Store={
  KEY:"english-learning-v1",
  d:{},
  load(){
    try{this.d=JSON.parse(localStorage.getItem(this.KEY))||{}}catch(e){this.d={}}
    COLS.forEach(k=>this.d[k]=this.d[k]||[]);
    this.d.grammar=this.d.grammar||{};
    this.d.goal=this.d.goal||90;
  },
  save(){try{localStorage.setItem(this.KEY,JSON.stringify(this.d))}catch(e){}Persist.sync()},
  get(c,id){return this.d[c].find(x=>x.id===id)},
  put(c,o){
    if(o.id){const i=this.d[c].findIndex(x=>x.id===o.id);this.d[c][i]=o}
    else{o.id=Date.now().toString(36)+Math.random().toString(36).slice(2,5);this.d[c].unshift(o)}
    this.save();return o;
  },
  del(c,id){this.d[c]=this.d[c].filter(x=>x.id!==id);this.save()},
  exportJSON(){
    const a=document.createElement("a");
    a.href=URL.createObjectURL(new Blob([JSON.stringify(this.d,null,2)],{type:"application/json"}));
    a.download="english-learning-backup-"+today()+".json";a.click();
  },
  importJSON(text){
    const o=JSON.parse(text);
    if(!o||typeof o!=="object"||Array.isArray(o))throw new Error("format salah");
    this.d=o;this.load();this.save();
  },
  /* Semua aktivitas dihitung langsung dari data yang dicatat, jadi selalu konsisten */
  acts(){
    const d=this.d,a=[];
    d.vocab.forEach(x=>a.push({date:x.date,skill:"vocab",min:0,text:"Kosakata: "+x.word}));
    [["reading","title"],["listening","title"],["writing","topic"],["speaking","topic"],["exam","source"]]
      .forEach(([k,f])=>d[k].forEach(x=>a.push({date:x.date,skill:k,min:+x.minutes||0,text:x[f]||x.type||""})));
    GRAMMAR.forEach(g=>{const s=d.grammar[g.id];if(s&&s.status==="selesai")a.push({date:s.done||today(),skill:"grammar",min:0,text:"Selesai: "+g.t})});
    return a.filter(x=>x.date).sort((x,y)=>y.date.localeCompare(x.date));
  }
};


/* Penyimpanan berlapis supaya data tidak gampang hilang:
   1) localStorage  2) IndexedDB (salinan cadangan + minta browser jangan hapus otomatis)
   3) File di komputer (otomatis tertulis tiap ada perubahan, Chrome/Edge) */
const Persist={
  db:null,fh:null,status:"",
  idb(){
    return this.db||(this.db=new Promise((ok,no)=>{
      const r=indexedDB.open("english-learning",1);
      r.onupgradeneeded=()=>r.result.createObjectStore("kv");
      r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error);
    }));
  },
  async kv(mode,fn){const db=await this.idb();return new Promise((ok,no)=>{const t=db.transaction("kv",mode),q=fn(t.objectStore("kv"));t.oncomplete=()=>ok(q&&q.result);t.onerror=()=>no(t.error)})},
  get:k=>Persist.kv("readonly",s=>s.get(k)),
  set:(k,v)=>Persist.kv("readwrite",s=>s.put(v,k)),
  empty(d){return COLS.every(k=>!(d[k]||[]).length)&&!Object.keys(d.grammar||{}).length},
  async sync(){
    clearTimeout(this._t);
    this._t=setTimeout(async()=>{
      const txt=JSON.stringify(Store.d);
      try{await this.set("data",txt)}catch(e){}
      if(this.fh){
        try{const w=await this.fh.createWritable();await w.write(txt);await w.close();this.status="ok"}
        catch(e){this.status="izin"}
      }
      if(this.ghCfg())this.ghQueue=(this.ghQueue||Promise.resolve()).then(()=>this.ghPush(txt)).catch(()=>{});
    },300);
  },
  async init(){
    try{if(navigator.storage&&navigator.storage.persist)await navigator.storage.persist()}catch(e){}
    try{this.fh=await this.get("fh")||null}catch(e){}
    let restored=false;
    if(this.empty(Store.d)){
      try{
        const t=await this.get("data");
        if(t){const o=JSON.parse(t);if(!this.empty(o)){Store.d=o;Store.load();localStorage.setItem(Store.KEY,JSON.stringify(Store.d));restored=true}}
      }catch(e){}
    }
    if(!restored&&this.empty(Store.d)&&this.ghCfg()){
      try{const o=await this.ghPull();if(o&&!this.empty(o)){Store.d=o;Store.load();localStorage.setItem(Store.KEY,JSON.stringify(Store.d));restored=true}}catch(e){}
    }
    if(restored&&typeof route==="function"){route();if(typeof toast==="function")toast("Data dipulihkan dari cadangan")}
  },
  /* ---- GitHub: data disimpan sebagai file JSON di repo lewat GitHub API ---- */
  ghCfg(){try{const c=JSON.parse(localStorage.getItem("elp-gh"));return c&&c.token&&c.owner&&c.repo?c:null}catch(e){return null}},
  ghSet(c){localStorage.setItem("elp-gh",JSON.stringify(c))},
  ghUrl(c){return "https://api.github.com/repos/"+encodeURIComponent(c.owner)+"/"+encodeURIComponent(c.repo)+"/contents/"+c.path.split("/").map(encodeURIComponent).join("/")},
  ghHead(c){return {"Authorization":"Bearer "+c.token,"Accept":"application/vnd.github+json","X-GitHub-Api-Version":"2022-11-28"}},
  async ghGet(c){
    const r=await fetch(this.ghUrl(c)+"?ref="+encodeURIComponent(c.branch),{headers:this.ghHead(c),cache:"no-store"});
    if(r.status===404)return null;
    if(!r.ok)throw new Error(r.status===401||r.status===403?"Token ditolak atau tidak punya izin (cek Contents: Read and write)":"GitHub error "+r.status);
    return r.json();
  },
  async ghPull(){
    const c=this.ghCfg();if(!c)throw new Error("Belum diatur");
    const f=await this.ghGet(c);if(!f)return null;
    const o=JSON.parse(decodeURIComponent(escape(atob(f.content.replace(/\s/g,"")))));
    if(!o||typeof o!=="object"||Array.isArray(o))throw new Error("format file salah");
    return o;
  },
  async ghPush(txt){
    const c=this.ghCfg();if(!c)return;
    try{
      const f=await this.ghGet(c);
      const body={message:"update vocab data "+new Date().toISOString().slice(0,16).replace("T"," "),content:btoa(unescape(encodeURIComponent(txt))),branch:c.branch};
      if(f)body.sha=f.sha;
      const r=await fetch(this.ghUrl(c),{method:"PUT",headers:{...this.ghHead(c),"Content-Type":"application/json"},body:JSON.stringify(body)});
      if(!r.ok)throw new Error("GitHub error "+r.status);
      this.ghStatus="Tersimpan ke GitHub "+new Date().toLocaleTimeString("id-ID");
    }catch(e){this.ghStatus="Gagal simpan ke GitHub: "+e.message}
  },
  async pickFile(){
    if(!window.showSaveFilePicker)throw new Error("Browser belum mendukung. Pakai Chrome atau Edge di laptop.");
    this.fh=await showSaveFilePicker({suggestedName:"english-learning-data.json",types:[{description:"JSON",accept:{"application/json":[".json"]}}]});
    await this.set("fh",this.fh);
    await this.sync();
  },
  async openFile(){
    const [h]=await showOpenFilePicker({types:[{description:"JSON",accept:{"application/json":[".json"]}}]});
    const o=JSON.parse(await (await h.getFile()).text());
    if(!o||typeof o!=="object"||Array.isArray(o))throw new Error("format salah");
    Store.d=o;Store.load();Store.save();
    this.fh=h;await this.set("fh",h);await this.sync();
  }
};
Persist.init();
