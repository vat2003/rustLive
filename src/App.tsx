import { invoke } from '@tauri-apps/api/core';
import React, { useState } from 'react';
import { Play, Pause, Trash2, Edit2, Plus, AlertCircle, CheckCircle, Clock, Settings, Activity } from 'lucide-react';
// import { writeFile } from '@tauri-apps/plugin-fs';
// import { appDataDir, join } from '@tauri-apps/api/path';
interface Stream {
  id: string;
  name: string;
  streamKey: string;
  // mediaFile: File | null;
  mediaUrl: string;
  mode: '24/7' | 'duration';
  duration?: number;
  schedule: 'now' | 'scheduled';
  scheduleTime?: string;
  status: 'idle' | 'running' | 'scheduled' | 'error';
  errors: string[];
  startedAt?: Date;
}

const App: React.FC = () => {
  const [streams, setStreams] = useState<Stream[]>([]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  // const fileInputRef = useRef<HTMLInputElement>(null);

  const [formData, setFormData] = useState({
    name: '',
    streamKey: '',
    mediaSource: 'local' as 'local' | 'gdrive',
    // mediaFile: null as File | null,
    mediaUrl: '',
    gdriveLink: '',
    mode: '24/7' as '24/7' | 'duration',
    duration: 60,
    schedule: 'now' as 'now' | 'scheduled',
    scheduleTime: ''
  });

  // const saveLocalFile = async (file: File): Promise<string> => {
  //   const dir = await appDataDir();
  //   const target = await join(dir, `media_${Date.now()}_${file.name}`);

  //   const arrayBuffer = await file.arrayBuffer();
  //   const bytes = new Uint8Array(arrayBuffer);

  //   await writeFile(target, bytes);

  //   return target; // Đây là đường dẫn thực, FFmpeg backend mở được
  // };

  const generateId = () => `stream_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;

  // const handleFileSelect = async () => {
  //   // Mở file picker native
  //   const path = await open({
  //     multiple: false,
  //     filters: [{ name: 'Video', extensions: ['mp4', 'mkv', 'mov'] }]
  //   });

  //   if (!path || typeof path !== 'string') {
  //     alert("No file selected");
  //     return;
  //   }

  //   alert("Selected file path: " + path);

  //   // Cập nhật formData: không cần mediaFile nữa, chỉ cần mediaUrl
  //   setFormData(prev => ({
  //     ...prev,
  //     mediaSource: 'local',
  //     mediaFile: null, // bỏ File object
  //     mediaUrl: path
  //   }));
  // };


  const handleMediaSourceChange = (source: 'local' | 'gdrive') => {
    setFormData({ 
      ...formData, 
      mediaSource: source,
      // mediaFile: null,
      mediaUrl: '',
      gdriveLink: ''
    });
    // if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleSubmit = () => {
    if (!formData.name || !formData.streamKey) {
      alert('Please fill all required fields');
      return;
    }

    if (formData.mediaSource === 'local' && !formData.mediaUrl) {
      alert('Please select a media file');
      return;
    }

    if (formData.mediaSource === 'gdrive' && !formData.gdriveLink) {
      alert('Please enter a Google Drive link');
      return;
    }

    const newStream: Stream = {
      id: editingId || generateId(),
      name: formData.name,
      streamKey: formData.streamKey,
      // mediaFile: formData.mediaSource === 'local' ? formData.mediaFile : null,
      mediaUrl: formData.mediaSource === 'local' ? formData.mediaUrl : formData.gdriveLink,
      mode: formData.mode,
      duration: formData.mode === 'duration' ? formData.duration : undefined,
      schedule: formData.schedule,
      scheduleTime: formData.schedule === 'scheduled' ? formData.scheduleTime : undefined,
      status: formData.schedule === 'now' ? 'idle' : 'scheduled',
      errors: []
    };

    if (editingId) {
      setStreams(streams.map(s => s.id === editingId ? newStream : s));
      setEditingId(null);
    } else {
      setStreams([...streams, newStream]);
    }

    resetForm();
  };

  const resetForm = () => {
    setFormData({
      name: '',
      streamKey: '',
      mediaSource: 'local',
      // mediaFile: null,
      mediaUrl: '',
      gdriveLink: '',
      mode: '24/7',
      duration: 60,
      schedule: 'now',
      scheduleTime: ''
    });
    setShowForm(false);
    setEditingId(null);
    // if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleEdit = (stream: Stream) => {
    const isGdrive = stream.mediaUrl.includes('drive.google.com') || stream.mediaUrl;
    setFormData({
      name: stream.name,
      streamKey: stream.streamKey,
      mediaSource: isGdrive ? 'gdrive' : 'local',
      // mediaFile: stream.mediaFile,
      mediaUrl: stream.mediaUrl,
      gdriveLink: isGdrive ? stream.mediaUrl : '',
      mode: stream.mode,
      duration: stream.duration || 60,
      schedule: stream.schedule,
      scheduleTime: stream.scheduleTime || ''
    });
    setEditingId(stream.id);
    setShowForm(true);
  };

  // Khi click Start stream
  const handleStart = async (stream: Stream) => {
    if (!stream.mediaUrl) {
      alert("Stream không có mediaUrl");
      return;
    }

    try {
      const inputPath = stream.mediaUrl;

      console.log("Starting stream", {
        id: stream.id,
        inputPath,
        streamKey: stream.streamKey,
      });
      const isTauri = () =>
        typeof (window as any).__TAURI_INTERNALS__ !== 'undefined';

      if (!isTauri()) {
        console.warn('Not running inside Tauri');
        return;
      }

      await invoke('start_stream', {
        id: stream.id,
        inputFile: inputPath.toString(),
        streamKey: stream.streamKey,
        url: 'rtmp://a.rtmp.youtube.com/live2'
      });

      setStreams(prev =>
        prev.map(s =>
          s.id === stream.id
            ? { ...s, status: 'running', startedAt: new Date() }
            : s
        )
      );
    } catch (e: any) {
      console.error("Failed to start stream:", e);
      alert(`Failed to start stream: ${e?.message ?? e}`);
    }
  };



  const handleStop = async (id: string) => {
    try {
      await invoke('stop_stream', { id });

      setStreams(prev =>
        prev.map(s =>
          s.id === id
            ? { ...s, status: 'idle', startedAt: undefined }
            : s
        )
      );
    } catch (e) {
      console.error('Failed to stop stream:', e);
      alert('Không thể dừng stream');
    }
  };

  const handleDelete = (id: string) => {
    setStreams(streams.filter(s => s.id !== id));
  };

  const createViaAPI = () => {
    const apiExample = {
      endpoint: '/api/streams',
      method: 'POST',
      body: {
        name: 'Stream Name',
        streamKey: 'your-youtube-stream-key',
        mediaUrl: 'https://example.com/video.mp4',
        mode: '24/7',
        schedule: 'now'
      }
    };
    console.log('API Example:', apiExample);
    alert('API endpoint documentation logged to console');
  };

  const getStatusColor = (status: string) => {
    switch (status) {
      case 'running': return 'bg-green-500';
      case 'scheduled': return 'bg-blue-500';
      case 'error': return 'bg-red-500';
      default: return 'bg-gray-500';
    }
  };

  const getStatusIcon = (status: string) => {
    switch (status) {
      case 'running': return <CheckCircle className="w-4 h-4" />;
      case 'scheduled': return <Clock className="w-4 h-4" />;
      case 'error': return <AlertCircle className="w-4 h-4" />;
      default: return <Activity className="w-4 h-4" />;
    }
  };

  const runningCount = streams.filter(s => s.status === 'running').length;
  const scheduledCount = streams.filter(s => s.status === 'scheduled').length;

  return (
    <div className="h-screen bg-gray-900 flex flex-col overflow-hidden">
      {/* Header */}
      <div className="bg-gray-800 border-b border-gray-700 px-6 py-3 flex items-center justify-between">
        <div className="flex items-center gap-4">
          <Activity className="w-6 h-6 text-red-500" />
          <h1 className="text-xl font-semibold text-white">YouTube Stream Manager</h1>
          <div className="flex gap-3 ml-6">
            <div className="px-3 py-1 bg-gray-700 rounded text-sm">
              <span className="text-gray-400">Running:</span>
              <span className="text-green-400 font-semibold ml-2">{runningCount}</span>
            </div>
            <div className="px-3 py-1 bg-gray-700 rounded text-sm">
              <span className="text-gray-400">Scheduled:</span>
              <span className="text-blue-400 font-semibold ml-2">{scheduledCount}</span>
            </div>
            <div className="px-3 py-1 bg-gray-700 rounded text-sm">
              <span className="text-gray-400">Total:</span>
              <span className="text-white font-semibold ml-2">{streams.length}</span>
            </div>
          </div>
        </div>
        <div className="flex gap-2">
          <button
            onClick={createViaAPI}
            className="px-4 py-1.5 bg-gray-700 hover:bg-gray-600 text-gray-300 rounded text-sm flex items-center gap-2 transition"
          >
            <Settings className="w-4 h-4" />
            API
          </button>
          <button
            onClick={() => setShowForm(!showForm)}
            className="px-4 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded text-sm flex items-center gap-2 transition"
          >
            <Plus className="w-4 h-4" />
            New Stream
          </button>
        </div>
      </div>

      <div className="flex flex-1 overflow-hidden">
        {/* Sidebar Form */}
        {showForm && (
          <div className="w-96 bg-gray-800 border-r border-gray-700 flex flex-col">
            <div className="px-4 py-3 border-b border-gray-700">
              <h2 className="text-lg font-semibold text-white">
                {editingId ? 'Edit Stream' : 'New Stream'}
              </h2>
            </div>
            
            <div className="flex-1 overflow-y-auto p-4 space-y-4">
              <div>
                <label className="block text-xs font-medium text-gray-400 mb-1.5">
                  Stream Name *
                </label>
                <input
                  type="text"
                  value={formData.name}
                  onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                  className="w-full px-3 py-2 bg-gray-700 border border-gray-600 rounded text-white text-sm focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                  placeholder="My Live Stream"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-gray-400 mb-1.5">
                  YouTube Stream Key *
                </label>
                <input
                  type="text"
                  value={formData.streamKey}
                  onChange={(e) => setFormData({ ...formData, streamKey: e.target.value })}
                  className="w-full px-3 py-2 bg-gray-700 border border-gray-600 rounded text-white text-sm focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                  placeholder="xxxx-xxxx-xxxx-xxxx"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-gray-400 mb-1.5">
                  Media Source *
                </label>
                <div className="flex gap-2 mb-3">
                  <button
                    onClick={() => handleMediaSourceChange('local')}
                    className={`flex-1 px-3 py-2 rounded text-sm font-medium transition ${
                      formData.mediaSource === 'local'
                        ? 'bg-blue-600 text-white'
                        : 'bg-gray-700 text-gray-300 hover:bg-gray-600'
                    }`}
                  >
                    Local File
                  </button>
                  <button
                    onClick={() => handleMediaSourceChange('gdrive')}
                    className={`flex-1 px-3 py-2 rounded text-sm font-medium transition ${
                      formData.mediaSource === 'gdrive'
                        ? 'bg-blue-600 text-white'
                        : 'bg-gray-700 text-gray-300 hover:bg-gray-600'
                    }`}
                  >
                    Google Drive
                  </button>
                </div>

                {formData.mediaSource === 'local' ? (
                  <>
                    <input
                      type="text"
                      value={formData.mediaUrl || ""}
                      onChange={(e) =>
                        setFormData({ ...formData, mediaUrl: e.target.value })
                      }
                      className="w-full px-3 py-2 bg-gray-700 border border-gray-600 rounded text-white text-sm focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                      placeholder='C:\video-livestream.flv' required
                    />
                    {formData.mediaUrl && (
                      <p className="text-xs text-gray-400 mt-1.5 break-all">
                        Đường dẫn: {formData.mediaUrl}
                      </p>
                    )}
                  </>
                ) : (
                  <>
                    <input
                      type="text"
                      value={formData.gdriveLink}
                      onChange={(e) =>
                        setFormData({ ...formData, gdriveLink: e.target.value })
                      }
                      className="w-full px-3 py-2 bg-gray-700 border border-gray-600 rounded text-white text-sm focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                      placeholder="https://drive.google.com/file/d/..."
                    />
                    <p className="text-xs text-gray-400 mt-1.5">Paste shareable Google Drive link</p>
                  </>
                )}

              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-gray-400 mb-1.5">Mode</label>
                  <select
                    value={formData.mode}
                    onChange={(e) => setFormData({ ...formData, mode: e.target.value as '24/7' | 'duration' })}
                    className="w-full px-3 py-2 bg-gray-700 border border-gray-600 rounded text-white text-sm focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                  >
                    <option value="24/7">24/7 Loop</option>
                    <option value="duration">Duration</option>
                  </select>
                </div>

                {formData.mode === 'duration' && (
                  <div>
                    <label className="block text-xs font-medium text-gray-400 mb-1.5">
                      Minutes
                    </label>
                    <input
                      type="number"
                      value={formData.duration}
                      onChange={(e) => setFormData({ ...formData, duration: parseInt(e.target.value) })}
                      className="w-full px-3 py-2 bg-gray-700 border border-gray-600 rounded text-white text-sm focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                      min="1"
                    />
                  </div>
                )}
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-gray-400 mb-1.5">Schedule</label>
                  <select
                    value={formData.schedule}
                    onChange={(e) => setFormData({ ...formData, schedule: e.target.value as 'now' | 'scheduled' })}
                    className="w-full px-3 py-2 bg-gray-700 border border-gray-600 rounded text-white text-sm focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                  >
                    <option value="now">Start Now</option>
                    <option value="scheduled">Schedule</option>
                  </select>
                </div>

                {formData.schedule === 'scheduled' && (
                  <div>
                    <label className="block text-xs font-medium text-gray-400 mb-1.5">
                      Time (GMT)
                    </label>
                    <input
                      type="datetime-local"
                      value={formData.scheduleTime}
                      onChange={(e) => setFormData({ ...formData, scheduleTime: e.target.value })}
                      className="w-full px-3 py-2 bg-gray-700 border border-gray-600 rounded text-white text-sm focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                    />
                  </div>
                )}
              </div>
            </div>

            <div className="p-4 border-t border-gray-700 flex gap-2">
              <button
                onClick={handleSubmit}
                className="flex-1 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded text-sm font-medium transition"
              >
                {editingId ? 'Update' : 'Create'}
              </button>
              <button
                onClick={resetForm}
                className="px-4 py-2 bg-gray-700 hover:bg-gray-600 text-gray-300 rounded text-sm transition"
              >
                Cancel
              </button>
            </div>
          </div>
        )}

        {/* Main Content */}
        <div className="flex-1 overflow-hidden flex flex-col">
          <div className="flex-1 overflow-y-auto p-4">
            {streams.length === 0 ? (
              <div className="h-full flex items-center justify-center">
                <div className="text-center">
                  <Activity className="w-16 h-16 text-gray-600 mx-auto mb-4" />
                  <p className="text-gray-400 text-lg">No streams configured</p>
                  <p className="text-gray-500 text-sm mt-1">Click "New Stream" to get started</p>
                </div>
              </div>
            ) : (
              <div className="grid gap-3">
                {streams.map((stream) => (
                  <div key={stream.id} className="bg-gray-800 border border-gray-700 rounded-lg p-4 hover:border-gray-600 transition">
                    <div className="flex items-start justify-between">
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-3 mb-2">
                          <h3 className="text-base font-semibold text-white truncate">{stream.name}</h3>
                          <div className={`${getStatusColor(stream.status)} px-2 py-0.5 rounded-full flex items-center gap-1.5 text-xs text-white`}>
                            {getStatusIcon(stream.status)}
                            <span className="uppercase font-medium">{stream.status}</span>
                          </div>
                        </div>
                        
                        <div className="grid grid-cols-4 gap-x-6 gap-y-1 text-xs mb-2">
                          <div className="flex items-center gap-2">
                            <span className="text-gray-500">Key:</span>
                            <span className="text-gray-300 font-mono">{stream.streamKey.substring(0, 12)}...</span>
                          </div>
                          <div className="flex items-center gap-2">
                            <span className="text-gray-500">Mode:</span>
                            <span className="text-gray-300">{stream.mode === '24/7' ? '24/7 Loop' : `${stream.duration}m`}</span>
                          </div>
                          <div className="flex items-center gap-2">
                            <span className="text-gray-500">Media:</span>
                            {/* <span className="text-gray-300 truncate">{stream.mediaFile?.name || 'URL'}</span> */}
                          </div>
                          <div className="flex items-center gap-2">
                            <span className="text-gray-500">Schedule:</span>
                            <span className="text-gray-300">{stream.schedule === 'now' ? 'Immediate' : stream.scheduleTime}</span>
                          </div>
                        </div>

                        {stream.startedAt && (
                          <div className="text-xs text-gray-400">
                            Started: {stream.startedAt.toLocaleString()}
                          </div>
                        )}

                        {stream.errors.length > 0 && (
                          <div className="mt-2 p-2 bg-red-900/20 border border-red-800 rounded">
                            <div className="flex items-center gap-1.5 text-red-400 text-xs font-medium mb-1">
                              <AlertCircle className="w-3 h-3" />
                              Errors:
                            </div>
                            {stream.errors.map((error, i) => (
                              <div key={i} className="text-xs text-red-300">• {error}</div>
                            ))}
                          </div>
                        )}
                      </div>

                      <div className="flex gap-1.5 ml-4">
                        {stream.status === 'running' ? (
                          <button
                            onClick={() => handleStop(stream.id)}
                            className="p-2 bg-orange-600 hover:bg-orange-700 text-white rounded transition"
                            title="Stop"
                          >
                            <Pause className="w-4 h-4" />
                          </button>
                        ) : (
                          <button
                            onClick={() => handleStart(stream)}
                            className="p-2 bg-green-600 hover:bg-green-700 text-white rounded transition"
                            title="Start"
                          >
                            <Play className="w-4 h-4" />
                          </button>
                        )}
                        <button
                          onClick={() => handleEdit(stream)}
                          className="p-2 bg-gray-700 hover:bg-gray-600 text-gray-300 rounded transition"
                          title="Edit"
                        >
                          <Edit2 className="w-4 h-4" />
                        </button>
                        <button
                          onClick={() => handleDelete(stream.id)}
                          className="p-2 bg-red-600 hover:bg-red-700 text-white rounded transition"
                          title="Delete"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export default App;