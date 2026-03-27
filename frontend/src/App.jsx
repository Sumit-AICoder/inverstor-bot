import React, { useState, useEffect, useRef } from 'react';
import axios from 'axios';
import { Upload, FileText, CheckCircle, Loader2, Download, Edit3, ArrowRight, RefreshCcw } from 'lucide-react';

const API_BASE = "http://localhost:8000";

function App() {
  const [file, setFile] = useState(null);
  const [uploadData, setUploadData] = useState(null);
  const [isUploading, setIsUploading] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [currentStep, setCurrentStep] = useState(null);
  const [results, setResults] = useState(null);
  const [commentary, setCommentary] = useState("");
  const [error, setError] = useState(null);
  const [steps, setSteps] = useState([
    { id: 'extract', label: 'Extraction', status: 'pending' },
    { id: 'generate', label: 'Drafting', status: 'pending' },
    { id: 'validate', label: 'Validation', status: 'pending' },
    { id: 'export', label: 'Exporting', status: 'pending' },
  ]);

  const ws = useRef(null);

  const handleFileUpload = async (event) => {
    const uploadedFile = event.target.files[0];
    if (!uploadedFile) return;

    setFile(uploadedFile);
    setIsUploading(true);
    setError(null);
    setResults(null);
    setCommentary("");
    setSteps(steps.map(s => ({ ...s, status: 'pending' })));

    const formData = new FormData();
    formData.append('file', uploadedFile);

    try {
      const response = await axios.post(`${API_BASE}/upload`, formData);
      setUploadData(response.data);
      setIsUploading(false);
      startProcessing(response.data);
    } catch (err) {
      setError("Upload failed. Please try again.");
      setIsUploading(false);
    }
  };

  const startProcessing = (data) => {
    setProcessing(true);
    setCurrentStep('extract');

    const socket = new WebSocket(`ws://localhost:8000/ws/process`);
    ws.current = socket;

    socket.onopen = () => {
      socket.send(JSON.stringify({
        file_path: data.file_path,
        file_type: data.file_type
      }));
    };

    socket.onmessage = (event) => {
      const msg = JSON.parse(event.data);

      if (msg.error) {
        setError(msg.error);
        setProcessing(false);
        return;
      }

      if (msg.status === 'all_done') {
        setProcessing(false);
        return;
      }

      if (msg.step) {
        setSteps(prev => prev.map(s => {
          if (s.id === msg.step) return { ...s, status: 'completed' };
          return s;
        }));

        // Update current step index
        const stepIdx = steps.findIndex(s => s.id === msg.step);
        if (stepIdx < steps.length - 1) {
          setCurrentStep(steps[stepIdx + 1].id);
        }

        if (msg.step === 'generate' && msg.data.drafted_commentary) {
          setCommentary(msg.data.drafted_commentary);
        }

        if (msg.step === 'export') {
          setResults(msg.data);
        }
      }
    };

    socket.onclose = () => {
      setProcessing(false);
    };
  };

  const handleExport = async () => {
    try {
      const response = await axios.post(`${API_BASE}/export`, {
        commentary: commentary,
        original_file_path: uploadData.file_path
      });
      window.open(`${API_BASE}${response.data.download_url}`, '_blank');
    } catch (err) {
      setError("Export failed.");
    }
  };

  return (
    <div className="app-container">
      <header className="header" style={{ display: 'flex', alignItems: 'center', gap: '1rem' }}>
        <img src="/unilever_logo.png" alt="Unilever Logo" style={{ height: '50px', objectFit: 'contain' }} />
        <div style={{ flex: 1 }}>
          <h1 style={{ margin: 0 }}>InvestorBot <span style={{ fontSize: '0.8rem', opacity: 0.6 }}>v2.0</span></h1>
          <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>Powered by Advanced Analytics</p>
        </div>
        <div className="button secondary" onClick={() => window.location.reload()}>
          <RefreshCcw size={16} /> Reset
        </div>
      </header>

      <main>
        {!uploadData && (
          <div className="card fade-in ingestion-hero">
            <div style={{ textAlign: 'center', marginBottom: '3rem' }}>
              <h2 style={{ fontSize: '2.5rem', marginBottom: '1rem', fontWeight: 800 }}>Financial Intelligence</h2>
              <p style={{ color: 'var(--text-muted)', fontSize: '1.2rem', maxWidth: '600px', margin: '0 auto' }}>
                Seamlessly convert press release templates into professional analyst commentary.
              </p>
            </div>

            <div style={{ display: 'flex', gap: '2rem', alignItems: 'flex-start' }}>
              <label className="file-box" style={{ flex: 2 }}>
                <input type="file" onChange={handleFileUpload} hidden accept=".jpg,.jpeg,.png,.docx" />
                <div className="file-box-icon">
                  <Upload size={64} strokeWidth={1.5} />
                </div>
                <h3>Drop your template here</h3>
                <p style={{ fontSize: '0.9rem', marginTop: '1rem', opacity: 0.6 }}>
                  Upload Image or Word Document (Max 20MB)
                </p>
              </label>

              <div className="features-grid" style={{ flex: 1 }}>
                <div className="feature-item">
                  <FileText className="feature-icon" size={24} />
                  <div>
                    <h4>Auto-Extraction</h4>
                    <p>OCR & NLP powered data capture</p>
                  </div>
                </div>
                <div className="feature-item">
                  <Edit3 className="feature-icon" size={24} />
                  <div>
                    <h4>Smart Drafting</h4>
                    <p>Professional analyst-style narrative</p>
                  </div>
                </div>
                <div className="feature-item">
                  <CheckCircle className="feature-icon" size={24} />
                  <div>
                    <h4>Validation</h4>
                    <p>Rules-based compliance check</p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {isUploading && (
          <div className="card fade-in" style={{ textAlign: 'center', padding: '4rem' }}>
            <Loader2 className="animate-spin" size={48} style={{ margin: '0 auto 1rem', color: 'var(--primary)' }} />
            <h2>Uploading and preparing file...</h2>
          </div>
        )}

        {(processing || results || (uploadData && !results)) && (
          <div className="card fade-in">
            <div className="progress-container">
              {steps.map((step) => (
                <div key={step.id} className={`progress-step ${step.id === currentStep ? 'active' : ''} ${step.status === 'completed' ? 'completed' : ''}`}>
                  <div className="step-circle">
                    {step.status === 'completed' ? <CheckCircle size={16} /> : steps.indexOf(step) + 1}
                  </div>
                  <span className="step-label">{step.label}</span>
                </div>
              ))}
            </div>

            {error && (
              <div style={{ color: 'var(--error)', padding: '1rem', background: 'rgba(239, 68, 68, 0.1)', borderRadius: '0.5rem', marginBottom: '1rem' }}>
                Error: {error}
              </div>
            )}

            {commentary && (
              <div className="fade-in">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
                  <h3>Generated Commentary</h3>
                  <div style={{ display: 'flex', gap: '0.5rem' }}>
                    <button className="button" onClick={handleExport} disabled={processing}>
                      <Download size={18} /> Download Word
                    </button>
                  </div>
                </div>
                <div style={{ background: 'rgba(0,0,0,0.2)', padding: '1.5rem', borderRadius: '1rem', border: '1px solid var(--glass-border)' }}>
                  <textarea
                    className="editor-area"
                    value={commentary}
                    onChange={(e) => setCommentary(e.target.value)}
                    placeholder="Results will appear here..."
                    disabled={processing}
                  />
                  <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '1rem', color: 'var(--text-muted)', fontSize: '0.8rem', gap: '0.5rem' }}>
                    <Edit3 size={14} /> This content is editable.
                  </div>
                </div>
              </div>
            )}

            {processing && !commentary && (
              <div style={{ textAlign: 'center', padding: '3rem' }}>
                <Loader2 className="animate-spin" size={32} style={{ margin: '0 auto 1rem', color: 'var(--primary)' }} />
                <p>Running LangGraph AI agents...</p>
                <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>Step: {currentStep}</p>
              </div>
            )}
          </div>
        )}
      </main>
    </div>
  );
}

export default App;
