// ╔══════════════════════════════════════════════════════════════════╗
// ║  PodcastAI – Full App                                           ║
// ║  Pages: Home · Upload · Dashboard · Live Captions · Chatbot    ║
// ║  + Persistent Podcast Player                                    ║
// ╚══════════════════════════════════════════════════════════════════╝
const { useState, useEffect, useRef, useCallback, useMemo } = React;
const API = "http://localhost:5000/api";

// ── Utilities ──────────────────────────────────────────────────────
function fmt(s) {
  if (!s && s !== 0) return "--:--";
  const m = Math.floor(s/60), sec = Math.floor(s%60);
  return `${String(m).padStart(2,"0")}:${String(sec).padStart(2,"0")}`;
}
function fmtDur(s) {
  if (!s) return "Unknown";
  const h=Math.floor(s/3600),m=Math.floor((s%3600)/60),sec=Math.floor(s%60);
  if(h>0) return `${h}h ${m}m`; if(m>0) return `${m}m ${sec}s`; return `${sec}s`;
}
const PB = { paper_bgcolor:"transparent", plot_bgcolor:"transparent",
  font:{color:"#8b8fa8",size:11}, margin:{l:55,r:20,t:30,b:45} };

// ── API ────────────────────────────────────────────────────────────
const api = {
  upload: async f => { const fd=new FormData(); fd.append("file",f);
    const r=await fetch(`${API}/upload`,{method:"POST",body:fd});
    if(!r.ok) throw new Error((await r.json()).error||"Upload failed"); return r.json(); },
  process: async id => { const r=await fetch(`${API}/process/${id}`,{method:"POST"});
    if(!r.ok) throw new Error((await r.json()).error||"Processing failed"); return r.json(); },
  search: async (id,q) => { const r=await fetch(`${API}/search/${id}?q=${encodeURIComponent(q)}`);
    if(!r.ok) throw new Error((await r.json()).error||"Search failed"); return r.json(); },
  jobs: async () => { try{const r=await fetch(`${API}/jobs`);return r.json();}catch{return{jobs:[]};} },
  results: async id => { const r=await fetch(`${API}/results/${id}`); return r.json(); },
};

// ── Shared UI atoms ────────────────────────────────────────────────
function Badge({label}){ return <span className={`sentiment-badge sentiment-${label}`}>{label}</span>; }
function KwTags({keywords}){
  if(!keywords?.length) return null;
  return <div className="keywords">{keywords.slice(0,6).map((k,i)=><span key={i} className="keyword-tag">{k.word}</span>)}</div>;
}
function VizCard({title,children,style}){
  return <div className="viz-container" style={style}>{title&&<div className="viz-title">{title}</div>}{children}</div>;
}
function Spinner(){ return <div className="spinner"/>; }

// ══════════════════════════════════════════════════════════════════
// PODCAST PLAYER  (persistent bottom bar)
// ══════════════════════════════════════════════════════════════════
function PodcastPlayer({ playerState, setPlayerState }) {
  const audioRef = useRef(null);
  const { src, title, segments, playing, currentTime } = playerState;
  const [duration, setDuration] = useState(0);
  const [vol, setVol] = useState(1);
  const [muted, setMuted] = useState(false);
  const [rate, setRate] = useState(1);
  const [dragging, setDragging] = useState(false);
  const progressRef = useRef();

  // current segment highlight
  const activeSeg = useMemo(()=>{
    if(!segments?.length) return null;
    return segments.findLast?.(s=>currentTime>=s.start_time) ||
      [...segments].reverse().find(s=>currentTime>=s.start_time) || null;
  },[segments,currentTime]);

  useEffect(()=>{
    const a=audioRef.current; if(!a) return;
    playing ? a.play().catch(()=>{}) : a.pause();
  },[playing]);

  useEffect(()=>{
    const a=audioRef.current; if(!a||!src) return;
    a.load(); if(playing) a.play().catch(()=>{});
  },[src]);

  useEffect(()=>{ if(audioRef.current) audioRef.current.playbackRate=rate; },[rate]);
  useEffect(()=>{ if(audioRef.current){ audioRef.current.volume=vol; audioRef.current.muted=muted; } },[vol,muted]);

  if(!src) return null;

  const pct = duration ? (currentTime/duration)*100 : 0;

  const seek = e => {
    const rect=progressRef.current.getBoundingClientRect();
    const ratio=(e.clientX-rect.left)/rect.width;
    const t=ratio*duration;
    audioRef.current.currentTime=t;
    setPlayerState(p=>({...p,currentTime:t}));
  };

  const jumpTo = t => {
    audioRef.current.currentTime=t;
    setPlayerState(p=>({...p,currentTime:t,playing:true}));
  };

  return (
    <div className="player-bar">
      <audio ref={audioRef} src={src}
        onTimeUpdate={e=>{ if(!dragging) setPlayerState(p=>({...p,currentTime:e.target.currentTime})); }}
        onLoadedMetadata={e=>setDuration(e.target.duration)}
        onEnded={()=>setPlayerState(p=>({...p,playing:false}))} />

      {/* Progress bar */}
      <div className="player-progress" ref={progressRef}
        onClick={seek} onMouseDown={()=>setDragging(true)} onMouseUp={()=>setDragging(false)}>
        <div className="player-progress-fill" style={{width:`${pct}%`}} />
        {/* Segment markers */}
        {segments?.map((s,i)=>(
          <div key={i} className="player-seg-marker"
            style={{left:`${duration?(s.start_time/duration)*100:0}%`}}
            title={s.topic_name || `Segment ${i+1}`} onClick={e=>{e.stopPropagation();jumpTo(s.start_time);}} />
        ))}
        <div className="player-thumb" style={{left:`${pct}%`}} />
      </div>

      <div className="player-body">
        {/* Left: info */}
        <div className="player-info">
          <span className="player-icon">🎙</span>
          <div>
            <div className="player-title">{title||"Podcast"}</div>
            {activeSeg && <div className="player-seg-label">{activeSeg.topic_name || `Segment #${activeSeg.segment_id+1}`} · {activeSeg.keywords?.[0]?.word||""}</div>}
          </div>
        </div>

        {/* Center: controls */}
        <div className="player-controls">
          <button className="player-btn" onClick={()=>jumpTo(Math.max(0,currentTime-10))} title="−10s">⏮</button>
          <button className="player-btn play-btn"
            onClick={()=>setPlayerState(p=>({...p,playing:!p.playing}))}>
            {playing ? "⏸" : "▶"}
          </button>
          <button className="player-btn" onClick={()=>jumpTo(Math.min(duration,currentTime+10))} title="+10s">⏭</button>
          <span className="player-time">{fmt(currentTime)} / {fmt(duration)}</span>
        </div>

        {/* Right: speed + volume */}
        <div className="player-right">
          <select className="player-speed" value={rate} onChange={e=>setRate(+e.target.value)}>
            {[0.5,0.75,1,1.25,1.5,1.75,2].map(r=><option key={r} value={r}>{r}×</option>)}
          </select>
          <button className="player-btn" onClick={()=>setMuted(m=>!m)}>{muted?"🔇":"🔊"}</button>
          <input type="range" min="0" max="1" step="0.05" value={muted?0:vol}
            className="player-vol" onChange={e=>{ setVol(+e.target.value); setMuted(false); }} />
        </div>
      </div>
    </div>
  );
}

// ══════════════════════════════════════════════════════════════════
// HOME PAGE
// ══════════════════════════════════════════════════════════════════
function HomePage({ onNavigate, jobs }) {
  const features = [
    { icon:"🎙", title:"Auto Transcription", desc:"Whisper AI converts speech to text with high accuracy across languages." },
    { icon:"🗂", title:"Segment Analysis", desc:"NLP detects natural topic boundaries and groups content intelligently." },
    { icon:"🔑", title:"Keyword Extraction", desc:"KeyBERT surfaces the most relevant phrases from every segment." },
    { icon:"😊", title:"Sentiment Analysis", desc:"Per-segment sentiment scoring with visual heatmaps and radar charts." },
    { icon:"📊", title:"Rich Analytics", desc:"Speaking pace, word counts, duration charts and more." },
    { icon:"💬", title:"AI Chatbot", desc:"Ask questions about your podcast and get instant answers." },
  ];
  return (
    <div className="home-page">
      {/* Hero */}
      <div className="hero">
        <div className="hero-badge">AI-Powered · Real-time · Open Source</div>
        <h1 className="hero-title">Understand Every Podcast<br/><span>Instantly</span></h1>
        <p className="hero-sub">Upload any podcast audio and get a full transcript, segment breakdown, keyword analysis, sentiment insights, and an AI chatbot — in minutes.</p>
        <div className="hero-actions">
          <button className="btn btn-primary hero-cta" onClick={()=>onNavigate("upload")}>🚀 Analyze a Podcast</button>
          {jobs.length>0&&<button className="btn btn-ghost hero-cta" onClick={()=>onNavigate("dashboard")}>📊 View Dashboard</button>}
        </div>
      </div>

      {/* Feature grid */}
      <div className="feature-grid">
        {features.map((f,i)=>(
          <div key={i} className="feature-card">
            <div className="feature-icon">{f.icon}</div>
            <div className="feature-title">{f.title}</div>
            <div className="feature-desc">{f.desc}</div>
          </div>
        ))}
      </div>

      {/* Recent analyses */}
      {jobs.length>0&&(
        <div className="home-recent">
          <h3>Recent Analyses</h3>
          <div className="home-job-grid">
            {jobs.slice(0,4).map(j=>(
              <div key={j.job_id} className="home-job-card" onClick={()=>onNavigate("dashboard",j.job_id)}>
                <div className="home-job-icon">🎧</div>
                <div className="home-job-id">{j.job_id.slice(0,12)}…</div>
                <div className="home-job-meta">{j.segment_count} segments · {fmtDur(j.duration)}</div>
                <div className="home-job-lang">{(j.language||"en").toUpperCase()}</div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

// ══════════════════════════════════════════════════════════════════
// UPLOAD PAGE
// ══════════════════════════════════════════════════════════════════
function UploadPage({ onDone }) {
  const [dragging, setDragging] = useState(false);
  const [file, setFile] = useState(null);
  const [status, setStatus] = useState("idle");
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState(null);
  const [log, setLog] = useState([]);
  const inputRef = useRef();

  const addLog = msg => setLog(l=>[...l, { msg, ts: new Date().toLocaleTimeString() }]);

  const handleFile = useCallback(f=>{ if(!f) return; setFile(f); setError(null); setStatus("idle"); setLog([]); },[]);
  const handleDrop = useCallback(e=>{ e.preventDefault(); setDragging(false); handleFile(e.dataTransfer.files[0]); },[handleFile]);

  const handleAnalyze = async () => {
    if(!file) return;
    setError(null); setLog([]);
    try {
      setStatus("uploading"); setProgress(15);
      addLog("Uploading audio file…");
      const up = await api.upload(file);
      setProgress(35); addLog(`✓ Uploaded — job ID: ${up.job_id.slice(0,8)}…`);

      setStatus("processing"); setProgress(50);
      addLog("Preprocessing audio (noise reduction, normalization)…");
      await new Promise(r=>setTimeout(r,600));
      setProgress(65); addLog("Running Whisper speech-to-text…");
      const result = await api.process(up.job_id);
      setProgress(85); addLog(`✓ Transcribed — ${result.transcript?.full_text?.split(" ").length||0} words`);
      addLog(`✓ Segmented — ${result.segment_count} segments detected`);
      addLog("✓ Keywords extracted · Sentiment scored");
      setProgress(100); setStatus("done");
      addLog("🎉 Analysis complete!");
      setTimeout(()=>onDone(result), 800);
    } catch(e) { setError(e.message); setStatus("error"); addLog(`✗ Error: ${e.message}`); }
  };

  return (
    <div className="upload-page">
      <div className="upload-page-inner">
        <h2 className="upload-heading">Upload a Podcast</h2>
        <p className="upload-sub">Supports MP3, WAV, M4A, OGG, FLAC · Max 500 MB</p>

        <div className={`upload-zone-lg ${dragging?"drag-over":""}`}
          onClick={()=>inputRef.current.click()}
          onDragOver={e=>{e.preventDefault();setDragging(true);}}
          onDragLeave={()=>setDragging(false)} onDrop={handleDrop}>
          <div className="upload-zone-icon">{file?"🎵":"🎙️"}</div>
          <div className="upload-zone-text">{file ? file.name : "Drop your podcast here or click to browse"}</div>
          {file && <div className="upload-zone-meta">{(file.size/1024/1024).toFixed(1)} MB · {file.type||"audio"}</div>}
          <input ref={inputRef} type="file" accept=".mp3,.wav,.m4a,.ogg,.flac,.mp4" style={{display:"none"}}
            onChange={e=>handleFile(e.target.files[0])} />
        </div>

        {error && <div className="error-banner">⚠ {error}</div>}

        {status!=="idle"&&(
          <div className="upload-progress-wrap">
            <div className="upload-progress-bar"><div className="upload-progress-fill" style={{width:`${progress}%`}}/></div>
            <div className="upload-log">
              {log.map((l,i)=><div key={i} className="upload-log-line"><span className="log-ts">{l.ts}</span>{l.msg}</div>)}
            </div>
          </div>
        )}

        <button className="btn btn-primary upload-submit"
          disabled={!file||status==="uploading"||status==="processing"} onClick={handleAnalyze}>
          {status==="uploading"||status==="processing" ? <><span className="btn-spinner"/>Analyzing…</> : "🚀 Analyze Podcast"}
        </button>
      </div>
    </div>
  );
}

// ══════════════════════════════════════════════════════════════════
// DASHBOARD PAGE  (all analysis tabs)
// ══════════════════════════════════════════════════════════════════
function StatsBar({ data }) {
  if(!data) return null;
  const {transcript,segments}=data;
  const pos=segments.filter(s=>s.sentiment?.label==="positive").length;
  const neg=segments.filter(s=>s.sentiment?.label==="negative").length;
  const avgW=segments.length?Math.round(segments.reduce((a,s)=>a+s.word_count,0)/segments.length):0;
  const wpm=Math.round((transcript?.full_text?.split(" ").length||0)/((transcript?.duration||1)/60));
  return (
    <div className="stats-grid">
      {[
        {v:fmtDur(transcript?.duration),l:"Duration"},
        {v:segments?.length||0,l:"Segments"},
        {v:transcript?.full_text?.split(" ").length||0,l:"Words"},
        {v:wpm,l:"Avg WPM"},
        {v:pos,l:"Positive",c:"var(--positive)"},
        {v:neg,l:"Negative",c:"var(--negative)"},
        {v:avgW,l:"Avg Words/Seg"},
        {v:(transcript?.language||"en").toUpperCase(),l:"Language"},
      ].map((s,i)=>(
        <div key={i} className="stat-card">
          <div className="value" style={s.c?{color:s.c}:{}}>{s.v}</div>
          <div className="label">{s.l}</div>
        </div>
      ))}
    </div>
  );
}

function SegmentCard({ segment, isActive, onClick, onPlay, onTest }) {
  const [expanded, setExpanded] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState(null);

  const runTest = async e => {
    e.stopPropagation();
    setTesting(true); setTestResult(null);
    try {
      const r = await fetch(`${API}/test/segment`, {
        method:"POST", headers:{"Content-Type":"application/json"},
        body: JSON.stringify({text: segment.text, segment_id: segment.segment_id})
      });
      setTestResult(await r.json());
    } catch(err) { setTestResult({error: err.message}); }
    setTesting(false);
  };

  return (
    <div className={`segment-card ${isActive?"active":""}`} onClick={onClick}>
      <div className="segment-header">
        <span className="segment-id">#{segment.segment_id+1}</span>
        <span className="segment-topic-name">{segment.topic_name || `Segment #${segment.segment_id+1}`}</span>
        <span className="segment-time">{fmt(segment.start_time)} → {fmt(segment.end_time)}</span>
        <Badge label={segment.sentiment?.label||"neutral"} />
        {onPlay&&<button className="seg-play-btn" onClick={e=>{e.stopPropagation();onPlay(segment.start_time);}} title="Jump to segment">▶</button>}
        <button className="seg-test-btn" onClick={runTest} disabled={testing} title="Re-test this segment">
          {testing ? "…" : "🧪 Test"}
        </button>
      </div>
      <p className="segment-summary">{segment.summary}</p>
      <KwTags keywords={segment.keywords} />
      <button className="segment-text-toggle" onClick={e=>{e.stopPropagation();setExpanded(v=>!v);}}>
        {expanded?"▲ Hide transcript":"▼ Show full transcript"}
      </button>
      {expanded&&<div className="segment-full-text">{segment.text}</div>}
      {testResult && !testResult.error && (
        <div className="seg-test-result" onClick={e=>e.stopPropagation()}>
          <div className="seg-test-result-header">
            🧪 Re-analysis Result
            <button style={{marginLeft:"auto",background:"none",border:"none",color:"var(--text-muted)",cursor:"pointer"}} onClick={e=>{e.stopPropagation();setTestResult(null);}}>✕</button>
          </div>
          <div style={{display:"flex",gap:12,flexWrap:"wrap",marginBottom:10}}>
            <div><span style={{color:"var(--text-muted)",fontSize:"0.78rem"}}>Segment Name</span><div style={{fontWeight:700,color:"var(--accent2)"}}>{testResult.topic_name||"—"}</div></div>
            <div><span style={{color:"var(--text-muted)",fontSize:"0.78rem"}}>Sentiment</span><div><Badge label={testResult.sentiment?.label||"neutral"}/></div></div>
            <div><span style={{color:"var(--text-muted)",fontSize:"0.78rem"}}>Score</span><div style={{fontFamily:"monospace",color:"var(--text-muted)"}}>{(testResult.sentiment?.score||0).toFixed(4)}</div></div>
            <div><span style={{color:"var(--text-muted)",fontSize:"0.78rem"}}>Words</span><div style={{color:"var(--accent)"}}>{testResult.word_count}</div></div>
          </div>
          <div style={{fontSize:"0.82rem",color:"var(--text-muted)",marginBottom:8}}>{testResult.summary}</div>
          <KwTags keywords={testResult.keywords}/>
        </div>
      )}
      {testResult?.error && <div className="error-banner" style={{marginTop:8}}>⚠ {testResult.error}</div>}
    </div>
  );
}

function SearchPanel({ jobId }) {
  const [q,setQ]=useState(""); const [res,setRes]=useState(null); const [loading,setLoading]=useState(false);
  const go=async()=>{ if(!q.trim()||!jobId) return; setLoading(true);
    try{setRes(await api.search(jobId,q));}catch(e){setRes({error:e.message});}finally{setLoading(false);} };
  return (
    <div>
      <div className="search-bar" style={{marginBottom:16}}>
        <span>🔍</span>
        <input placeholder="Search transcript…" value={q} onChange={e=>setQ(e.target.value)} onKeyDown={e=>e.key==="Enter"&&go()} />
        <button className="btn btn-ghost" style={{padding:"4px 12px"}} onClick={go} disabled={loading}>{loading?"…":"Go"}</button>
      </div>
      {res&&!res.error&&(
        <div>
          <p style={{color:"var(--text-muted)",fontSize:"0.85rem",marginBottom:12}}>{res.total} match{res.total!==1?"es":""} for "{res.query}"</p>
          {res.matches.map((m,i)=>(
            <div key={i} className="segment-card" style={{marginBottom:10}}>
              <div className="segment-header"><span className="segment-id">#{m.segment_id+1}</span><span className="segment-time">{fmt(m.start_time)} → {fmt(m.end_time)}</span></div>
              {m.matching_sentences.map((s,j)=><p key={j} className="segment-summary">…{s}…</p>)}
              <KwTags keywords={m.keywords} />
            </div>
          ))}
          {res.total===0&&<div className="empty-state"><div className="icon">🔎</div><p>No matches found</p></div>}
        </div>
      )}
      {res?.error&&<div className="error-banner">⚠ {res.error}</div>}
    </div>
  );
}

// ── Visualize sub-tabs ─────────────────────────────────────────────
function AnalyticsTab({ data }) {
  const {segments,transcript}=data;
  const r1=useRef(),r2=useRef(),r3=useRef(),r4=useRef();
  useEffect(()=>{
    if(!segments?.length) return;
    const sc={positive:"#6c63ff",negative:"#f44336",neutral:"#00d4aa"};
    if(r1.current) Plotly.newPlot(r1.current,[{type:"bar",x:segments.map((s,i)=>s.topic_name||`S${i+1}`),y:segments.map(s=>s.word_count),marker:{color:segments.map(s=>sc[s.sentiment?.label||"neutral"]),opacity:0.85},hovertemplate:"<b>%{x}</b><br>Words: %{y}<extra></extra>"}],{...PB,title:{text:"Word Count per Segment",font:{color:"#e8eaf6",size:13}},xaxis:{gridcolor:"#2e3248",color:"#8b8fa8"},yaxis:{gridcolor:"#2e3248",color:"#8b8fa8",title:"Words"},height:250},{responsive:true,displayModeBar:false});
    if(r2.current){const pos=segments.filter(s=>s.sentiment?.label==="positive").length,neg=segments.filter(s=>s.sentiment?.label==="negative").length,neu=segments.filter(s=>s.sentiment?.label==="neutral").length;Plotly.newPlot(r2.current,[{type:"pie",hole:0.55,labels:["Positive","Negative","Neutral"],values:[pos,neg,neu],marker:{colors:["#4caf50","#f44336","#9e9e9e"]},textinfo:"label+percent",textfont:{color:"#e8eaf6",size:12},hovertemplate:"<b>%{label}</b><br>%{value} segments<extra></extra>"}],{...PB,title:{text:"Sentiment Distribution",font:{color:"#e8eaf6",size:13}},height:250,margin:{l:20,r:20,t:40,b:20},legend:{font:{color:"#8b8fa8"}}},{responsive:true,displayModeBar:false});}
    if(r3.current){const wpm=segments.map(s=>{const m=(s.end_time-s.start_time)/60;return m>0?Math.round(s.word_count/m):0;});Plotly.newPlot(r3.current,[{type:"scatter",mode:"lines+markers",x:segments.map((s,i)=>s.topic_name||`S${i+1}`),y:wpm,line:{color:"#6c63ff",width:2.5},marker:{color:"#00d4aa",size:8},fill:"tozeroy",fillcolor:"rgba(108,99,255,0.1)",hovertemplate:"<b>%{x}</b><br>%{y} wpm<extra></extra>"}],{...PB,title:{text:"Speaking Pace (WPM)",font:{color:"#e8eaf6",size:13}},xaxis:{gridcolor:"#2e3248",color:"#8b8fa8"},yaxis:{gridcolor:"#2e3248",color:"#8b8fa8",title:"WPM"},height:230},{responsive:true,displayModeBar:false});}
    if(r4.current) Plotly.newPlot(r4.current,[{type:"bar",orientation:"h",x:segments.map(s=>s.duration),y:segments.map((s,i)=>s.topic_name||`S${i+1}`),marker:{color:"#00d4aa",opacity:0.8},hovertemplate:"<b>%{y}</b><br>%{x}s<extra></extra>"}],{...PB,title:{text:"Segment Duration (s)",font:{color:"#e8eaf6",size:13}},xaxis:{gridcolor:"#2e3248",color:"#8b8fa8",title:"Seconds"},yaxis:{gridcolor:"#2e3248",color:"#8b8fa8",autorange:"reversed"},height:Math.max(200,segments.length*30),margin:{l:60,r:20,t:40,b:45}},{responsive:true,displayModeBar:false});
  },[segments]);
  const tw=transcript?.full_text?.split(" ").length||0,td=transcript?.duration||1;
  const wpm=Math.round(tw/(td/60));
  const lng=segments.reduce((a,s)=>s.duration>a.duration?s:a,segments[0]);
  const mw=segments.reduce((a,s)=>s.word_count>a.word_count?s:a,segments[0]);
  return (
    <div>
      <div className="analytics-insights">
        {[{icon:"⚡",v:`${wpm} wpm`,l:"Overall Pace"},{icon:"⏱",v:fmtDur(lng?.duration),l:`Longest: ${lng?.topic_name||`Segment #${lng?lng.segment_id+1:"-"}`}`},{icon:"📝",v:`${mw?.word_count} words`,l:`Most Words: ${mw?.topic_name||`Segment #${mw?mw.segment_id+1:"-"}`}`},{icon:"🗂",v:`${segments.length} segments`,l:"Segments Detected"}].map((c,i)=>(
          <div key={i} className="insight-card"><div className="insight-icon">{c.icon}</div><div><div className="insight-value">{c.v}</div><div className="insight-label">{c.l}</div></div></div>
        ))}
      </div>
      <div className="viz-grid-2"><VizCard title=""><div ref={r1}/></VizCard><VizCard title=""><div ref={r2}/></VizCard></div>
      <VizCard title=""><div ref={r3}/></VizCard>
      <VizCard title=""><div ref={r4}/></VizCard>
    </div>
  );
}

function TimelineTab({ segments, onJump }) {
  const ref=useRef(); const [sel,setSel]=useState(null);
  useEffect(()=>{
    if(!segments?.length||!ref.current) return;
    const sc={positive:"#4caf50",negative:"#f44336",neutral:"#9e9e9e"};
    const traces=segments.map((s,i)=>({type:"bar",orientation:"h",x:[s.duration],y:[s.topic_name||`Segment ${i+1}`],base:[s.start_time],marker:{color:sc[s.sentiment?.label||"neutral"],opacity:0.85,line:{width:0}},text:[`${s.summary?.slice(0,70)}…`],hovertemplate:`<b>${s.topic_name||`Segment ${i+1}`}</b><br>⏱ ${fmt(s.start_time)} → ${fmt(s.end_time)}<br>📝 ${s.word_count} words<br>%{text}<extra></extra>`,showlegend:false,customdata:[i]}));
    ["positive","negative","neutral"].forEach(l=>traces.push({type:"bar",orientation:"h",x:[0],y:[""],base:[0],marker:{color:sc[l]},name:l.charAt(0).toUpperCase()+l.slice(1),showlegend:true}));
    Plotly.newPlot(ref.current,traces,{...PB,title:{text:"Segment Timeline — colored by sentiment",font:{color:"#e8eaf6",size:14}},xaxis:{title:"Time (seconds)",gridcolor:"#2e3248",color:"#8b8fa8",zeroline:false},yaxis:{gridcolor:"#2e3248",color:"#8b8fa8",autorange:"reversed"},height:Math.max(300,segments.length*42+80),bargap:0.35,legend:{font:{color:"#8b8fa8"},orientation:"h",y:-0.12},margin:{l:80,r:20,t:50,b:60}},{responsive:true,displayModeBar:false});
    ref.current.on("plotly_click",d=>{const idx=d.points[0]?.data?.customdata?.[0];if(idx!==undefined)setSel(segments[idx]);});
  },[segments]);
  return (
    <div>
      <VizCard title=""><div ref={ref}/></VizCard>
      {sel?(
        <div className="timeline-detail">
          <div className="timeline-detail-header">
            <span className="segment-id">#{sel.segment_id+1}</span>
            <span className="segment-topic-name">{sel.topic_name || `Segment #${sel.segment_id+1}`}</span>
            <span className="segment-time">{fmt(sel.start_time)} → {fmt(sel.end_time)}</span>
            <Badge label={sel.sentiment?.label||"neutral"} />
            {onJump&&<button className="btn btn-ghost" style={{padding:"4px 12px",marginLeft:8}} onClick={()=>onJump(sel.start_time)}>▶ Play from here</button>}
            <button className="segment-text-toggle" style={{marginLeft:"auto"}} onClick={()=>setSel(null)}>✕</button>
          </div>
          <p style={{color:"var(--text-muted)",fontSize:"0.88rem",margin:"10px 0"}}>{sel.summary}</p>
          <KwTags keywords={sel.keywords}/>
          <div className="segment-full-text" style={{marginTop:10}}>{sel.text}</div>
        </div>
      ):<p style={{color:"var(--text-muted)",fontSize:"0.82rem",textAlign:"center",marginTop:8}}>Click any bar to inspect that segment</p>}
    </div>
  );
}

function KeywordsTab({ segments }) {
  const r1=useRef(),r2=useRef(); const [idx,setIdx]=useState(0);
  const allKw={};
  segments.forEach(s=>s.keywords?.forEach(k=>{const w=k.word.toLowerCase();allKw[w]=(allKw[w]||0)+k.score;}));
  const top=Object.entries(allKw).sort((a,b)=>b[1]-a[1]).slice(0,20).map(([word,score])=>({word,score:Math.round(score*1000)/1000}));
  const segKw=segments[idx]?.keywords||[];
  useEffect(()=>{
    if(!r1.current||!top.length) return;
    Plotly.newPlot(r1.current,[{type:"scatter",mode:"markers+text",x:top.map((_,i)=>Math.cos(i*2*Math.PI/top.length)*(0.4+Math.random()*0.5)),y:top.map((_,i)=>Math.sin(i*2*Math.PI/top.length)*(0.4+Math.random()*0.5)),text:top.map(k=>k.word),textposition:"top center",textfont:{color:"#e8eaf6",size:top.map(k=>Math.max(10,Math.min(22,k.score*300+10)))},marker:{size:top.map(k=>Math.max(14,Math.min(50,k.score*400+14))),color:top.map((_,i)=>`hsl(${i*360/top.length},70%,55%)`),opacity:0.85,line:{width:0}},hovertemplate:"<b>%{text}</b><br>Score: %{customdata:.4f}<extra></extra>",customdata:top.map(k=>k.score)}],{...PB,title:{text:"Global Keyword Cloud",font:{color:"#e8eaf6",size:13}},xaxis:{visible:false,range:[-1.4,1.4]},yaxis:{visible:false,range:[-1.4,1.4]},height:320,margin:{l:10,r:10,t:40,b:10}},{responsive:true,displayModeBar:false});
  },[segments]);
  useEffect(()=>{
    if(!r2.current||!segKw.length) return;
    Plotly.newPlot(r2.current,[{type:"bar",orientation:"h",x:segKw.map(k=>k.score),y:segKw.map(k=>k.word),marker:{color:segKw.map((_,i)=>`hsl(${260+i*15},70%,60%)`),opacity:0.9},hovertemplate:"<b>%{y}</b><br>%{x:.4f}<extra></extra>"}],{...PB,title:{text:`Keywords — ${segments[idx]?.topic_name||`Segment ${idx+1}`}`,font:{color:"#e8eaf6",size:13}},xaxis:{gridcolor:"#2e3248",color:"#8b8fa8",title:"Score"},yaxis:{gridcolor:"#2e3248",color:"#8b8fa8",autorange:"reversed"},height:260,margin:{l:110,r:20,t:40,b:45}},{responsive:true,displayModeBar:false});
  },[idx,segments]);
  return (
    <div>
      <VizCard title=""><div ref={r1}/></VizCard>
      <VizCard title="">
        <div style={{display:"flex",gap:6,flexWrap:"wrap",marginBottom:12}}>
          {segments.map((s,i)=><button key={i} className="btn btn-ghost" style={{padding:"3px 10px",fontSize:"0.78rem",...(idx===i?{borderColor:"var(--accent)",color:"var(--accent)"}:{})}} onClick={()=>setIdx(i)}>{s.topic_name||`S${i+1}`}</button>)}
        </div>
        <div ref={r2}/>
      </VizCard>
      <VizCard title="🔑 Top Keywords">
        <div className="kw-table">
          <div className="kw-table-head"><span>Keyword</span><span>Score</span><span>Topics</span></div>
          {top.slice(0,12).map((kw,i)=>{
            const inT=segments.filter(s=>s.keywords?.some(k=>k.word.toLowerCase()===kw.word)).map(s=>`#${s.segment_id+1}`).join(", ");
            return <div key={i} className="kw-table-row"><span className="keyword-tag">{kw.word}</span><span style={{color:"var(--accent2)",fontFamily:"monospace"}}>{kw.score.toFixed(4)}</span><span style={{color:"var(--text-muted)",fontSize:"0.8rem"}}>{inT||"—"}</span></div>;
          })}
        </div>
      </VizCard>
    </div>
  );
}

function SentimentTab({ segments }) {
  const r1=useRef(),r2=useRef(),r3=useRef();
  useEffect(()=>{
    if(!segments?.length) return;
    const scores=segments.map(s=>s.sentiment?.score||0),labels=segments.map((s,i)=>s.topic_name||`T${i+1}`);
    if(r1.current) Plotly.newPlot(r1.current,[{type:"scatter",mode:"lines",x:labels,y:Array(labels.length).fill(0),line:{color:"rgba(255,255,255,0.1)",width:1,dash:"dot"},showlegend:false,hoverinfo:"skip"},{type:"bar",name:"Score",x:labels,y:scores,marker:{color:scores.map(v=>v>=0?"#4caf50":"#f44336"),opacity:0.75},hovertemplate:"<b>%{x}</b><br>%{y:.4f}<extra></extra>"},{type:"scatter",mode:"lines+markers",name:"Trend",x:labels,y:scores,line:{color:"#6c63ff",width:2.5,shape:"spline"},marker:{color:"#fff",size:7,line:{color:"#6c63ff",width:2}},hovertemplate:"<b>%{x}</b><br>%{y:.4f}<extra></extra>"}],{...PB,title:{text:"Sentiment Score per Segment",font:{color:"#e8eaf6",size:14}},xaxis:{gridcolor:"#2e3248",color:"#8b8fa8"},yaxis:{gridcolor:"#2e3248",color:"#8b8fa8",title:"Score",zeroline:true,zerolinecolor:"#444"},height:270,legend:{font:{color:"#8b8fa8"},orientation:"h",y:-0.2},barmode:"overlay"},{responsive:true,displayModeBar:false});
    if(r2.current) Plotly.newPlot(r2.current,[{type:"heatmap",z:[scores],x:labels,y:["Sentiment"],colorscale:[[0,"#f44336"],[0.5,"#9e9e9e"],[1,"#4caf50"]],zmin:-0.1,zmax:0.1,hovertemplate:"<b>%{x}</b><br>%{z:.4f}<extra></extra>",showscale:true,colorbar:{tickfont:{color:"#8b8fa8"},title:{text:"Score",font:{color:"#8b8fa8"}},len:0.8}}],{...PB,title:{text:"Sentiment Heatmap",font:{color:"#e8eaf6",size:13}},xaxis:{color:"#8b8fa8",gridcolor:"#2e3248"},yaxis:{color:"#8b8fa8"},height:150,margin:{l:80,r:60,t:40,b:40}},{responsive:true,displayModeBar:false});
    if(r3.current){const pos=segments.filter(s=>s.sentiment?.label==="positive").length,neg=segments.filter(s=>s.sentiment?.label==="negative").length,neu=segments.filter(s=>s.sentiment?.label==="neutral").length,mx=Math.max(...segments.map(s=>Math.abs(s.sentiment?.score||0))),av=segments.reduce((a,s)=>a+Math.abs(s.sentiment?.score||0),0)/segments.length;Plotly.newPlot(r3.current,[{type:"scatterpolar",fill:"toself",r:[pos,neg,neu,+(mx*100).toFixed(1),+(av*100).toFixed(1),pos],theta:["Positive","Negative","Neutral","Max Intensity","Avg Intensity","Positive"],fillcolor:"rgba(108,99,255,0.2)",line:{color:"#6c63ff",width:2},marker:{color:"#00d4aa",size:7}}],{...PB,title:{text:"Sentiment Radar",font:{color:"#e8eaf6",size:13}},polar:{bgcolor:"transparent",radialaxis:{visible:true,color:"#444",gridcolor:"#2e3248"},angularaxis:{color:"#8b8fa8",gridcolor:"#2e3248"}},height:290,margin:{l:40,r:40,t:50,b:40}},{responsive:true,displayModeBar:false});}
  },[segments]);
  return (
    <div>
      <VizCard title=""><div ref={r1}/></VizCard>
      <div className="viz-grid-2"><VizCard title=""><div ref={r2}/></VizCard><VizCard title=""><div ref={r3}/></VizCard></div>
      <VizCard title="📋 Sentiment Breakdown">
        <div className="kw-table">
          <div className="kw-table-head sentiment-head"><span>#</span><span>Segment Name</span><span>Label</span><span>Score</span><span>Words</span><span>Duration</span></div>
          {segments.map((s,i)=>(
            <div key={i} className="kw-table-row sentiment-row">
              <span style={{color:"var(--accent)",fontWeight:600}}>#{i+1}</span>
              <span style={{color:"var(--text-muted)",fontSize:"0.8rem"}}>{s.topic_name||`Segment #${i+1}`}</span>
              <Badge label={s.sentiment?.label||"neutral"}/>
              <span style={{fontFamily:"monospace",color:s.sentiment?.score>0?"var(--positive)":s.sentiment?.score<0?"var(--negative)":"var(--neutral)"}}>{(s.sentiment?.score||0).toFixed(4)}</span>
              <span style={{color:"var(--text-muted)"}}>{s.word_count}</span>
              <span style={{color:"var(--text-muted)"}}>{fmtDur(s.duration)}</span>
            </div>
          ))}
        </div>
      </VizCard>
    </div>
  );
}

function VisualizeTab({ data, onJump }) {
  const [vt,setVt]=useState("analytics");
  const tabs=[{id:"analytics",l:"📈 Analytics"},{id:"timeline",l:"⏱ Timeline"},{id:"keywords",l:"🔑 Keywords"},{id:"sentiment",l:"😊 Sentiment"}];
  return (
    <div>
      <div className="sub-tabs">{tabs.map(t=><button key={t.id} className={`sub-tab ${vt===t.id?"active":""}`} onClick={()=>setVt(t.id)}>{t.l}</button>)}</div>
      {vt==="analytics"&&<AnalyticsTab data={data}/>}
      {vt==="timeline"&&<TimelineTab segments={data.segments} onJump={onJump}/>}
      {vt==="keywords"&&<KeywordsTab segments={data.segments}/>}
      {vt==="sentiment"&&<SentimentTab segments={data.segments}/>}
    </div>
  );
}

function DashboardPage({ result, jobs, onLoadJob, playerState, setPlayerState }) {
  const [tab,setTab]=useState("segments");
  const [activeSeg,setActiveSeg]=useState(null);
  const TABS=[{id:"segments",l:"📋 Segments"},{id:"transcript",l:"📄 Transcript"},{id:"visualize",l:"📊 Visualize"},{id:"search",l:"🔍 Search"}];

  const jumpTo = t => setPlayerState(p=>({...p,currentTime:t,playing:true}));

  if(!result) return (
    <div className="empty-state" style={{paddingTop:80}}>
      <div className="icon">📊</div>
      <h2 style={{marginBottom:8}}>No analysis loaded</h2>
      <p>Upload a podcast or select a recent analysis below.</p>
      {jobs.length>0&&(
        <div className="home-job-grid" style={{marginTop:24,justifyContent:"center"}}>
          {jobs.map(j=><div key={j.job_id} className="home-job-card" onClick={()=>onLoadJob(j.job_id)}>
            <div className="home-job-icon">🎧</div>
            <div className="home-job-id">{j.job_id.slice(0,12)}…</div>
            <div className="home-job-meta">{j.segment_count} segments · {fmtDur(j.duration)}</div>
          </div>)}
        </div>
      )}
    </div>
  );

  return (
    <div>
      <StatsBar data={result}/>
      <div className="tabs">{TABS.map(t=><button key={t.id} className={`tab ${tab===t.id?"active":""}`} onClick={()=>setTab(t.id)}>{t.l}</button>)}</div>
      {tab==="segments"&&<div className="segment-list">{result.segments.map(s=><SegmentCard key={s.segment_id} segment={s} isActive={activeSeg===s.segment_id} onClick={()=>setActiveSeg(s.segment_id===activeSeg?null:s.segment_id)} onPlay={playerState.src?jumpTo:null}/>)}</div>}
      {tab==="transcript"&&<div className="transcript-block">{result.transcript.full_text}</div>}
      {tab==="visualize"&&<VisualizeTab data={result} onJump={playerState.src?jumpTo:null}/>}
      {tab==="search"&&<SearchPanel jobId={result.job_id}/>}
    </div>
  );
}

// ══════════════════════════════════════════════════════════════════
// LIVE CAPTIONS PAGE
// ══════════════════════════════════════════════════════════════════
function LiveCaptionsPage({ result, playerState, setPlayerState }) {
  const [fontSize, setFontSize] = useState(18);
  const [autoScroll, setAutoScroll] = useState(true);
  const captionRef = useRef();
  const { currentTime } = playerState;

  // Find active whisper segment by current playback time
  const segments = result?.transcript_segments || result?.segments || [];
  const activeSeg = useMemo(()=>{
    if(!result?.segments?.length) return null;
    return result.segments.findLast?.(s=>currentTime>=s.start_time) ||
      [...(result.segments)].reverse().find(s=>currentTime>=s.start_time) || null;
  },[result,currentTime]);

  // Auto-scroll active caption into view
  useEffect(()=>{
    if(autoScroll && captionRef.current) {
      const el = captionRef.current.querySelector(".caption-active");
      if(el) el.scrollIntoView({behavior:"smooth",block:"center"});
    }
  },[activeSeg,autoScroll]);

  if(!result) return (
    <div className="empty-state" style={{paddingTop:80}}>
      <div className="icon">💬</div>
      <h2 style={{marginBottom:8}}>No podcast loaded</h2>
      <p>Upload and analyze a podcast first, then use Live Captions to follow along.</p>
    </div>
  );

  return (
    <div className="captions-page">
      <div className="captions-toolbar">
        <span style={{color:"var(--text-muted)",fontSize:"0.85rem"}}>🔴 Live Captions</span>
        <div style={{display:"flex",alignItems:"center",gap:12,marginLeft:"auto"}}>
          <label style={{color:"var(--text-muted)",fontSize:"0.82rem"}}>Font size</label>
          <input type="range" min="12" max="32" value={fontSize} onChange={e=>setFontSize(+e.target.value)} style={{width:80}}/>
          <span style={{color:"var(--accent)",fontSize:"0.82rem",minWidth:28}}>{fontSize}px</span>
          <label style={{display:"flex",alignItems:"center",gap:6,color:"var(--text-muted)",fontSize:"0.82rem",cursor:"pointer"}}>
            <input type="checkbox" checked={autoScroll} onChange={e=>setAutoScroll(e.target.checked)}/> Auto-scroll
          </label>
        </div>
      </div>

      {/* Big caption display */}
      <div className="caption-hero">
        <div className="caption-hero-text" style={{fontSize:fontSize+8}}>
          {activeSeg ? activeSeg.text : "Play the podcast to see live captions…"}
        </div>
        {activeSeg&&<div className="caption-hero-meta">
          {activeSeg.topic_name || `Segment #${activeSeg.segment_id+1}`} · {fmt(activeSeg.start_time)} → {fmt(activeSeg.end_time)}
          <Badge label={activeSeg.sentiment?.label||"neutral"}/>
        </div>}
      </div>

      {/* Scrollable transcript with highlights */}
      <div className="captions-scroll" ref={captionRef}>
        {result.segments.map((seg,i)=>{
          const isActive = activeSeg?.segment_id === seg.segment_id;
          const isPast = currentTime > seg.end_time;
          return (
            <div key={i} className={`caption-line ${isActive?"caption-active":""} ${isPast&&!isActive?"caption-past":""}`}
              onClick={()=>setPlayerState(p=>({...p,currentTime:seg.start_time,playing:true}))}>
              <span className="caption-ts">{fmt(seg.start_time)}</span>
              <span className="caption-text" style={{fontSize}}>{seg.text}</span>
              {isActive&&<span className="caption-cursor">▌</span>}
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ══════════════════════════════════════════════════════════════════
// CHATBOT PAGE
// ══════════════════════════════════════════════════════════════════
function ChatbotPage({ result }) {
  const [messages, setMessages] = useState([
    { role:"assistant", text:"Hi! I've analyzed your podcast. Ask me anything about it — segments, keywords, sentiment, specific moments, or summaries." }
  ]);
  const [input, setInput] = useState("");
  const [thinking, setThinking] = useState(false);
  const bottomRef = useRef();

  useEffect(()=>{ bottomRef.current?.scrollIntoView({behavior:"smooth"}); },[messages]);

  const buildContext = () => {
    if(!result) return "";
    const segs = result.segments.map((s,i)=>
      `Segment ${i+1} "${s.topic_name||`Segment #${i+1}`}" [${fmt(s.start_time)}-${fmt(s.end_time)}]: ${s.summary} Keywords: ${s.keywords?.map(k=>k.word).join(", ")}. Sentiment: ${s.sentiment?.label}.`
    ).join("\n");
    return `Podcast transcript summary:\nLanguage: ${result.transcript?.language}\nDuration: ${fmtDur(result.transcript?.duration)}\nSegments:\n${segs}\n\nFull transcript excerpt:\n${result.transcript?.full_text?.slice(0,2000)}`;
  };

  const smartAnswer = (q) => {
    if(!result) return "Please upload and analyze a podcast first.";
    const ql = q.toLowerCase();
    const segs = result.segments;

    // Topic count
    if(ql.includes("how many topic")||ql.includes("number of topic")||ql.includes("how many segment"))
      return `The podcast has **${segs.length} segments** detected.`;

    // Duration
    if(ql.includes("how long")||ql.includes("duration")||ql.includes("length"))
      return `The podcast is **${fmtDur(result.transcript?.duration)}** long.`;

    // Language
    if(ql.includes("language")||ql.includes("what language"))
      return `The podcast is in **${(result.transcript?.language||"en").toUpperCase()}**.`;

    // Sentiment overall
    if(ql.includes("overall sentiment")||ql.includes("general sentiment")){
      const pos=segs.filter(s=>s.sentiment?.label==="positive").length;
      const neg=segs.filter(s=>s.sentiment?.label==="negative").length;
      const neu=segs.filter(s=>s.sentiment?.label==="neutral").length;
      return `Overall sentiment: **${pos} positive**, **${neg} negative**, **${neu} neutral** segments out of ${segs.length} total.`;
    }

    // Most positive/negative
    if(ql.includes("most positive")){
      const s=segs.reduce((a,b)=>(b.sentiment?.score||0)>(a.sentiment?.score||0)?b:a,segs[0]);
      return `The most positive segment is **"${s.topic_name||`Segment #${s.segment_id+1}`}"** (${fmt(s.start_time)}–${fmt(s.end_time)}) with score ${(s.sentiment?.score||0).toFixed(4)}.\n\n"${s.summary}"`;
    }
    if(ql.includes("most negative")){
      const s=segs.reduce((a,b)=>(b.sentiment?.score||0)<(a.sentiment?.score||0)?b:a,segs[0]);
      return `The most negative segment is **"${s.topic_name||`Segment #${s.segment_id+1}`}"** (${fmt(s.start_time)}–${fmt(s.end_time)}) with score ${(s.sentiment?.score||0).toFixed(4)}.\n\n"${s.summary}"`;
    }

    // Longest segment
    if(ql.includes("longest topic")||ql.includes("longest segment")){
      const s=segs.reduce((a,b)=>b.duration>a.duration?b:a,segs[0]);
      return `The longest segment is **"${s.topic_name||`Segment #${s.segment_id+1}`}"** at **${fmtDur(s.duration)}** (${fmt(s.start_time)}–${fmt(s.end_time)}).\n\n"${s.summary}"`;
    }

    // Keywords
    if(ql.includes("keyword")||ql.includes("key phrase")||ql.includes("main topic")){
      const allKw={};
      segs.forEach(s=>s.keywords?.forEach(k=>{allKw[k.word]=(allKw[k.word]||0)+k.score;}));
      const top=Object.entries(allKw).sort((a,b)=>b[1]-a[1]).slice(0,8).map(([w])=>w);
      return `The top keywords across the entire podcast are:\n**${top.join(", ")}**`;
    }

    // Summary
    if(ql.includes("summarize")||ql.includes("summary")||ql.includes("what is this podcast about")||ql.includes("what's this podcast")){
      const summaries=segs.slice(0,5).map((s,i)=>`• **${s.topic_name||`Segment ${i+1}`}**: ${s.summary}`).join("\n");
      return `Here's a summary of the podcast:\n\n${summaries}${segs.length>5?`\n\n…and ${segs.length-5} more segments.`:""}`;
    }

    // Segment N
    const topicMatch=ql.match(/(?:topic|segment)\s*#?(\d+)/);
    if(topicMatch){
      const n=parseInt(topicMatch[1])-1;
      if(n>=0&&n<segs.length){
        const s=segs[n];
        return `**"${s.topic_name||`Segment #${n+1}`}"** (${fmt(s.start_time)} → ${fmt(s.end_time)})\n\n${s.summary}\n\nKeywords: ${s.keywords?.map(k=>k.word).join(", ")||"none"}\nSentiment: ${s.sentiment?.label} (${(s.sentiment?.score||0).toFixed(4)})\nWords: ${s.word_count}`;
      }
    }

    // Word count
    if(ql.includes("word count")||ql.includes("how many word"))
      return `The transcript contains **${result.transcript?.full_text?.split(" ").length||0} words**.`;

    // Speaking pace
    if(ql.includes("pace")||ql.includes("wpm")||ql.includes("words per minute")||ql.includes("fast")||ql.includes("slow")){
      const tw=result.transcript?.full_text?.split(" ").length||0;
      const wpm=Math.round(tw/((result.transcript?.duration||1)/60));
      return `The average speaking pace is **${wpm} words per minute**.`;
    }

    // Fallback: search transcript
    const words=q.split(" ").filter(w=>w.length>3);
    const matched=segs.filter(s=>words.some(w=>s.text?.toLowerCase().includes(w.toLowerCase())));
    if(matched.length){
      return `I found **${matched.length} segment(s)** mentioning that:\n\n${matched.slice(0,3).map(s=>`• **${s.topic_name||`Segment #${s.segment_id+1}`}** (${fmt(s.start_time)}): ${s.summary}`).join("\n")}`;
    }

    return `I couldn't find a specific answer for that. Try asking about:\n• Segments, keywords, or sentiment\n• "Summarize the podcast"\n• "What is Segment #3 about?"\n• "What are the main keywords?"\n• "How long is the podcast?"`;
  };

  const send = async () => {
    if(!input.trim()) return;
    const userMsg = { role:"user", text:input };
    setMessages(m=>[...m,userMsg]);
    setInput(""); setThinking(true);
    await new Promise(r=>setTimeout(r,400+Math.random()*600));
    const answer = smartAnswer(input);
    setMessages(m=>[...m,{role:"assistant",text:answer}]);
    setThinking(false);
  };

  const suggestions = ["Summarize the podcast","What are the main keywords?","Which segment is most positive?","How long is the podcast?","What is Segment #1 about?","What's the speaking pace?"];

  return (
    <div className="chatbot-page">
      <div className="chat-messages">
        {messages.map((m,i)=>(
          <div key={i} className={`chat-msg ${m.role}`}>
            <div className="chat-avatar">{m.role==="assistant"?"🤖":"👤"}</div>
            <div className="chat-bubble">
              {m.text.split("\n").map((line,j)=>{
                const bold = line.replace(/\*\*(.+?)\*\*/g,"<strong>$1</strong>");
                return <p key={j} dangerouslySetInnerHTML={{__html:bold}} style={{margin:"2px 0"}}/>;
              })}
            </div>
          </div>
        ))}
        {thinking&&(
          <div className="chat-msg assistant">
            <div className="chat-avatar">🤖</div>
            <div className="chat-bubble chat-thinking"><span/><span/><span/></div>
          </div>
        )}
        <div ref={bottomRef}/>
      </div>

      {/* Suggestions */}
      {messages.length<=1&&(
        <div className="chat-suggestions">
          {suggestions.map((s,i)=><button key={i} className="chat-suggestion" onClick={()=>{setInput(s);}}>{s}</button>)}
        </div>
      )}

      <div className="chat-input-row">
        <input className="chat-input" placeholder="Ask anything about the podcast…"
          value={input} onChange={e=>setInput(e.target.value)}
          onKeyDown={e=>e.key==="Enter"&&!e.shiftKey&&send()} />
        <button className="btn btn-primary" style={{width:"auto",padding:"10px 20px"}} onClick={send} disabled={thinking||!input.trim()}>Send</button>
      </div>
    </div>
  );
}

// ══════════════════════════════════════════════════════════════════
// TESTING PAGE
// ══════════════════════════════════════════════════════════════════
function TestingPage({ result }) {
  const [health, setHealth] = useState(null);
  const [healthLoading, setHealthLoading] = useState(false);
  const [segText, setSegText] = useState("");
  const [segResult, setSegResult] = useState(null);
  const [segLoading, setSegLoading] = useState(false);
  const [segError, setSegError] = useState(null);
  const [selectedSeg, setSelectedSeg] = useState(null);

  const runHealthCheck = async () => {
    setHealthLoading(true);
    try {
      const r = await fetch(`${API}/test/health`);
      setHealth(await r.json());
    } catch(e) { setHealth({status:"error",checks:{network:{status:"error",value:e.message}}}); }
    setHealthLoading(false);
  };

  const runSegmentTest = async (text, id) => {
    if(!text?.trim()) return;
    setSegLoading(true); setSegError(null); setSegResult(null);
    try {
      const r = await fetch(`${API}/test/segment`, {
        method:"POST", headers:{"Content-Type":"application/json"},
        body: JSON.stringify({text, segment_id: id||0})
      });
      const data = await r.json();
      if(data.error) throw new Error(data.error);
      setSegResult(data);
    } catch(e) { setSegError(e.message); }
    setSegLoading(false);
  };

  const statusIcon = s => s==="ok"?"✅":s==="warn"?"⚠️":"❌";
  const statusColor = s => s==="ok"?"var(--positive)":s==="warn"?"#ff9800":"var(--negative)";

  return (
    <div style={{maxWidth:900,margin:"0 auto"}}>
      {/* ── System Health ── */}
      <div className="test-section">
        <div className="test-section-header">
          <div>
            <div className="test-section-title">🔧 System Health Check</div>
            <div className="test-section-sub">Verify all backend components are working correctly</div>
          </div>
          <button className="btn btn-primary" style={{padding:"8px 20px"}} onClick={runHealthCheck} disabled={healthLoading}>
            {healthLoading ? <><span className="btn-spinner"/>Running…</> : "▶ Run Check"}
          </button>
        </div>
        {health && (
          <div className="test-results">
            <div className="test-overall" style={{color: health.status==="ok"?"var(--positive)":"var(--negative)"}}>
              {health.status==="ok" ? "✅ All systems operational" : "⚠️ Some issues detected"}
            </div>
            <div className="test-checks-grid">
              {Object.entries(health.checks||{}).map(([key,val])=>(
                <div key={key} className="test-check-card">
                  <div className="test-check-icon">{statusIcon(val.status)}</div>
                  <div>
                    <div className="test-check-name">{key.charAt(0).toUpperCase()+key.slice(1)}</div>
                    <div className="test-check-val" style={{color:statusColor(val.status)}}>{val.value}</div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
        {!health && !healthLoading && (
          <div className="test-placeholder">Click "Run Check" to test all backend components</div>
        )}
      </div>

      {/* ── Segment Testing ── */}
      <div className="test-section">
        <div className="test-section-header">
          <div>
            <div className="test-section-title">🧪 Segment Testing</div>
            <div className="test-section-sub">Re-run keyword extraction, summarization and sentiment on any text</div>
          </div>
        </div>

        {/* Pick from loaded segments */}
        {result?.segments?.length > 0 && (
          <div style={{marginBottom:14}}>
            <div style={{fontSize:"0.82rem",color:"var(--text-muted)",marginBottom:8}}>Pick a segment from current analysis:</div>
            <div style={{display:"flex",gap:6,flexWrap:"wrap"}}>
              {result.segments.map((s,i)=>(
                <button key={i} className={`btn btn-ghost ${selectedSeg===i?"active-seg-btn":""}`}
                  style={{padding:"4px 12px",fontSize:"0.78rem",...(selectedSeg===i?{borderColor:"var(--accent)",color:"var(--accent)"}:{})}}
                  onClick={()=>{ setSelectedSeg(i); setSegText(s.text); setSegResult(null); setSegError(null); }}>
                  #{i+1} {s.topic_name||""}
                </button>
              ))}
            </div>
          </div>
        )}

        <textarea className="test-textarea" placeholder="Paste or type any text to test the analysis pipeline…"
          value={segText} onChange={e=>{setSegText(e.target.value);setSelectedSeg(null);setSegResult(null);setSegError(null);}} rows={5}/>

        <div style={{display:"flex",gap:10,alignItems:"center",marginTop:10}}>
          <button className="btn btn-primary" style={{padding:"8px 24px"}} onClick={()=>runSegmentTest(segText,selectedSeg)}
            disabled={segLoading||!segText.trim()}>
            {segLoading ? <><span className="btn-spinner"/>Analyzing…</> : "🧪 Test Segment"}
          </button>
          {segText && <button className="btn btn-ghost" style={{padding:"8px 14px"}} onClick={()=>{setSegText("");setSegResult(null);setSegError(null);setSelectedSeg(null);}}>Clear</button>}
          <span style={{color:"var(--text-muted)",fontSize:"0.8rem",marginLeft:"auto"}}>{segText.split(/\s+/).filter(Boolean).length} words</span>
        </div>

        {segError && <div className="error-banner" style={{marginTop:12}}>⚠ {segError}</div>}

        {segResult && (
          <div className="test-seg-result">
            <div className="test-seg-result-title">📊 Analysis Result</div>
            <div className="test-seg-grid">
              {/* Sentiment */}
              <div className="test-seg-card">
                <div className="test-seg-card-label">Sentiment</div>
                <Badge label={segResult.sentiment?.label||"neutral"}/>
                <div style={{fontFamily:"monospace",fontSize:"0.85rem",color:"var(--text-muted)",marginTop:6}}>
                  score: {(segResult.sentiment?.score||0).toFixed(4)}
                </div>
              </div>
              {/* Word count */}
              <div className="test-seg-card">
                <div className="test-seg-card-label">Word Count</div>
                <div style={{fontSize:"1.8rem",fontWeight:800,color:"var(--accent)"}}>{segResult.word_count}</div>
              </div>
              {/* Topic name */}
              <div className="test-seg-card" style={{gridColumn:"span 2"}}>
                <div className="test-seg-card-label">Generated Segment Name</div>
                <div style={{fontSize:"1.1rem",fontWeight:700,color:"var(--accent2)",marginTop:4}}>{segResult.topic_name||"—"}</div>
              </div>
            </div>
            {/* Summary */}
            <div className="test-seg-summary-block">
              <div className="test-seg-card-label" style={{marginBottom:6}}>Summary</div>
              <p style={{color:"var(--text-muted)",fontSize:"0.88rem",lineHeight:1.7}}>{segResult.summary}</p>
            </div>
            {/* Keywords */}
            <div style={{marginTop:14}}>
              <div className="test-seg-card-label" style={{marginBottom:8}}>Keywords</div>
              <div style={{display:"flex",flexWrap:"wrap",gap:8}}>
                {segResult.keywords?.map((k,i)=>(
                  <div key={i} className="test-kw-chip">
                    <span className="keyword-tag">{k.word}</span>
                    <span style={{fontSize:"0.72rem",color:"var(--text-muted)",marginLeft:4}}>{k.score.toFixed(3)}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

// ══════════════════════════════════════════════════════════════════
// ROOT APP
// ══════════════════════════════════════════════════════════════════
function App() {
  const [page, setPage] = useState("home");
  const [result, setResult] = useState(null);
  const [jobs, setJobs] = useState([]);
  const [playerState, setPlayerState] = useState({ src:null, title:"", segments:[], playing:false, currentTime:0 });
  const [audioFile, setAudioFile] = useState(null); // blob URL for player

  useEffect(()=>{ api.jobs().then(d=>setJobs(d.jobs||[])); },[result]);

  const handleUploadDone = (data) => {
    setResult(data);
    // Set player source to stream the uploaded audio
    setPlayerState(p=>({
      ...p,
      src: `${API}/audio/${data.job_id}`,
      title: data.job_id?.slice(0,12)+"…",
      segments: data.segments,
      playing: false,
      currentTime: 0,
    }));
    setPage("dashboard");
  };

  const loadJob = async (jobId) => {
    const data = await api.results(jobId);
    setResult(data);
    setPlayerState(p=>({
      ...p,
      src: `${API}/audio/${jobId}`,
      title: jobId?.slice(0,12)+"…",
      segments: data.segments,
      playing: false,
      currentTime: 0,
    }));
    setPage("dashboard");
  };

  const navigate = (p, jobId) => {
    if(jobId) loadJob(jobId);
    else setPage(p);
  };

  const NAV = [
    { id:"home",     icon:"🏠", label:"Home" },
    { id:"upload",   icon:"⬆️", label:"Upload" },
    { id:"dashboard",icon:"📊", label:"Dashboard" },
    { id:"captions", icon:"💬", label:"Live Captions" },
    { id:"chatbot",  icon:"🤖", label:"Chatbot" },
    { id:"testing",  icon:"🧪", label:"Testing" },
  ];

  return (
    <div className="app" style={{paddingBottom: playerState.src ? 120 : 0}}>
      {/* Top nav */}
      <header className="topnav">
        <div className="topnav-logo" onClick={()=>setPage("home")}>🎙 PodcastAI</div>
        <nav className="topnav-links">
          {NAV.map(n=>(
            <button key={n.id} className={`nav-link ${page===n.id?"active":""}`} onClick={()=>setPage(n.id)}>
              <span className="nav-icon">{n.icon}</span>
              <span className="nav-label">{n.label}</span>
            </button>
          ))}
        </nav>
        {result&&(
          <div className="topnav-right">
            <span className="topnav-badge">✓ {result.segment_count} segments</span>
          </div>
        )}
      </header>

      {/* Page content */}
      <main className="page-content">
        {page==="home"     && <HomePage onNavigate={navigate} jobs={jobs}/>}
        {page==="upload"   && <UploadPage onDone={data=>{ handleUploadDone(data); }}/>}
        {page==="dashboard"&& <DashboardPage result={result} jobs={jobs} onLoadJob={loadJob} playerState={playerState} setPlayerState={setPlayerState}/>}
        {page==="captions" && <LiveCaptionsPage result={result} playerState={playerState} setPlayerState={setPlayerState}/>}
        {page==="chatbot"  && <ChatbotPage result={result}/>}
        {page==="testing"  && <TestingPage result={result}/>}
      </main>

      {/* Persistent player */}
      <PodcastPlayer playerState={playerState} setPlayerState={setPlayerState}/>
    </div>
  );
}

ReactDOM.createRoot(document.getElementById("root")).render(<App/>);
