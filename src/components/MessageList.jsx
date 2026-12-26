import React, { useEffect, useRef, useState } from 'react';
import { FileText, Download, Image as ImageIcon, Copy, Check, Bookmark, ChevronDown, ChevronUp, Pencil, X, RotateCcw } from 'lucide-react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import rehypeSanitize, { defaultSchema } from 'rehype-sanitize';
import { usePromptsStore } from '../store/usePromptsStore';
import { getCostColorClass } from '../utils/costColors';

const COLLAPSE_THRESHOLD = 100; // Characters before collapse button appears

const CopyButton = ({ text, className, iconSize = 14, label = "Copy" }) => {
    const [copied, setCopied] = useState(false);

    const handleCopy = async (e) => {
        e.stopPropagation();
        try {
            await navigator.clipboard.writeText(text);
            setCopied(true);
            setTimeout(() => setCopied(false), 2000);
        } catch (err) {
            console.error('Failed to copy:', err);
        }
    };

    return (
        <button
            onClick={handleCopy}
            className={`p-1.5 hover:bg-white/10 rounded-md transition-colors text-gray-400 hover:text-white ${className}`}
            title="Copy to clipboard"
            aria-label={label}
        >
            {copied ? <Check size={iconSize} className="text-green-400" /> : <Copy size={iconSize} />}
        </button>
    );
};

const SavePromptButton = ({ text, className, iconSize = 14 }) => {
    const [saved, setSaved] = useState(false);
    const { addPrompt } = usePromptsStore();

    const handleSave = async (e) => {
        e.stopPropagation();
        try {
            addPrompt(text);
            setSaved(true);
            setTimeout(() => setSaved(false), 2000);
        } catch (err) {
            console.error('Failed to save prompt:', err);
        }
    };

    return (
        <button
            onClick={handleSave}
            className={`p-1.5 hover:bg-white/10 rounded-md transition-colors text-gray-400 hover:text-white ${className}`}
            title="Save as prompt"
            aria-label={saved ? 'Prompt saved' : 'Save as prompt'}
        >
            {saved ? <Check size={iconSize} className="text-green-400" /> : <Bookmark size={iconSize} />}
        </button>
    );
};

// Text Skeleton Loader Component (for chat models)
const TextSkeletonLoader = () => (
    <div className="flex justify-start" aria-label="Thinking...">
        <div
            data-testid="skeleton-loader"
            className="px-4 py-3 rounded-2xl rounded-tl-none ml-2 shadow-xs min-w-[200px] border border-brand-border overflow-hidden"
            style={{ background: 'oklch(0.18 0.025 264)' }}
        >
            <span className="sr-only">Thinking...</span>
            <div className="space-y-2.5">
                <div data-testid="skeleton-bar" className="h-3 rounded-full skeleton-shimmer" style={{ width: '85%' }}></div>
                <div data-testid="skeleton-bar" className="h-3 rounded-full skeleton-shimmer" style={{ width: '60%', animationDelay: '0.1s' }}></div>
                <div data-testid="skeleton-bar" className="h-3 rounded-full skeleton-shimmer" style={{ width: '75%', animationDelay: '0.2s' }}></div>
                <div data-testid="skeleton-bar" className="h-3 rounded-full skeleton-shimmer" style={{ width: '45%', animationDelay: '0.3s' }}></div>
            </div>
        </div>
    </div>
);

// Image Skeleton Loader Component (for image generation models)
const ImageSkeletonLoader = () => (
    <div className="flex justify-start" aria-label="Generating image...">
        <div
            data-testid="skeleton-loader"
            className="rounded-2xl rounded-tl-none ml-2 shadow-xs border border-brand-border overflow-hidden"
            style={{ background: 'oklch(0.18 0.025 264)' }}
        >
            <span className="sr-only">Generating image...</span>
            <div className="w-48 h-48 relative flex items-center justify-center">
                {/* Placeholder image icon with pulse */}
                <div className="skeleton-shimmer rounded-lg w-40 h-40 flex items-center justify-center">
                    <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" className="text-gray-600">
                        <rect x="3" y="3" width="18" height="18" rx="2" />
                        <circle cx="8.5" cy="8.5" r="1.5" />
                        <path d="M21 15l-5-5L5 21" />
                    </svg>
                </div>
            </div>
        </div>
    </div>
);

// Unified Skeleton Loader
const SkeletonLoader = ({ isImageModel = false }) => (
    isImageModel ? <ImageSkeletonLoader /> : <TextSkeletonLoader />
);

export default function MessageList({ messages, isLoading, isImageModel = false, onViewFile, onEditMessage }) {
    const containerRef = useRef(null);
    const [collapsedMessages, setCollapsedMessages] = useState({});
    const [editingMessage, setEditingMessage] = useState(null);
    const [editContent, setEditContent] = useState('');

    // Auto-scroll to bottom
    useEffect(() => {
        if (containerRef.current) {
            containerRef.current.scrollTo({
                top: containerRef.current.scrollHeight,
                behavior: 'smooth'
            });
        }
    }, [messages, isLoading]);

    const toggleCollapse = (index) => {
        setCollapsedMessages(prev => ({
            ...prev,
            [index]: !prev[index]
        }));
    };

    const handleEditStart = (index, content) => {
        setEditingMessage(index);
        setEditContent(content);
    };

    const handleEditCancel = () => {
        setEditingMessage(null);
        setEditContent('');
    };

    const handleEditSubmit = () => {
        if (onEditMessage && editContent.trim()) {
            onEditMessage(editingMessage, editContent);
        }
        handleEditCancel();
    };

    if (messages.length === 0 && !isLoading) {
        return (
            <div className="flex-1 flex flex-col items-center justify-center text-gray-500 p-4 text-center">
                <p className="mb-2 font-medium text-gray-400">No messages yet.</p>
                <p className="text-sm">Drag & drop a file, start typing, or add page content to context.</p>
                <p className="mt-4 text-[11px] opacity-60 font-mono">Toggle with Alt + J</p>
            </div>
        );
    }

    return (
        <div ref={containerRef} className="flex-1 overflow-y-auto p-4 space-y-5">
            {messages.map((m, i) => {
                const isCollapsed = collapsedMessages[i];
                const isLongMessage = m.content && m.content.length > COLLAPSE_THRESHOLD;
                const isEditing = editingMessage === i;

                return (
                    <div key={i} data-message-role={m.role} className={`group flex ${m.role === 'user' ? 'justify-end' : 'justify-start'} animate-in fade-in slide-in-from-bottom-2 duration-300`}>

                        {/* Copy, Save, Edit Buttons for User (Left side) */}
                        {m.role === 'user' && (
                            <div className="opacity-0 group-hover:opacity-100 transition-opacity self-center mr-2 shrink-0 flex flex-col gap-1">
                                <CopyButton text={m.content} label="Copy message" />
                                <SavePromptButton text={m.content} />
                                {onEditMessage && (
                                    <button
                                        onClick={() => handleEditStart(i, m.content)}
                                        className="p-1.5 hover:bg-white/10 rounded-md transition-colors text-gray-400 hover:text-white"
                                        title="Edit message"
                                    >
                                        <Pencil size={14} />
                                    </button>
                                )}
                                {isLongMessage && (
                                    <button
                                        onClick={() => toggleCollapse(i)}
                                        className="p-1.5 hover:bg-white/10 rounded-md transition-colors text-gray-400 hover:text-white"
                                        title={isCollapsed ? "Expand message" : "Collapse message"}
                                    >
                                        {isCollapsed ? <ChevronDown size={14} /> : <ChevronUp size={14} />}
                                    </button>
                                )}
                            </div>
                        )}

                        <div
                            className={`max-w-[88%] p-3.5 rounded-2xl text-[15px] leading-relaxed shadow-xs transition-all duration-200 ${m.role === 'user'
                                ? 'bg-brand-cyan/10 text-white border border-brand-cyan/20 rounded-tr-none' // User bubble
                                : m.role === 'assistant'
                                    ? 'bg-brand-card text-gray-200 border border-brand-border rounded-tl-none' // Assistant bubble
                                    : 'bg-red-500/10 text-red-200 border border-red-500/20 mx-auto w-full max-w-[95%] text-center italic' // System/Error bubble
                                }`}
                        >
                            {/* Edit Mode */}
                            {isEditing ? (
                                <div className="space-y-2">
                                    <textarea
                                        value={editContent}
                                        onChange={(e) => setEditContent(e.target.value)}
                                        className="w-full p-2 bg-brand-input text-white border border-brand-border rounded-lg resize-none focus:outline-hidden focus:border-brand-cyan/50"
                                        rows={4}
                                        autoFocus
                                    />
                                    <div className="flex justify-end gap-2">
                                        <button
                                            onClick={handleEditCancel}
                                            className="p-1.5 hover:bg-white/10 rounded-md text-gray-400 hover:text-white"
                                            title="Cancel edit"
                                        >
                                            <X size={16} />
                                        </button>
                                        <button
                                            onClick={handleEditSubmit}
                                            className="p-1.5 bg-brand-cyan/20 hover:bg-brand-cyan/30 rounded-md text-brand-cyan"
                                            title="Regenerate response"
                                        >
                                            <RotateCcw size={16} />
                                        </button>
                                    </div>
                                </div>
                            ) : (
                                <>
                                    {m.files && m.files.length > 0 && (
                                        <div className="mb-3 flex flex-wrap gap-2">
                                            {m.files.map((f, idx) => (
                                                <div
                                                    key={idx}
                                                    onClick={() => onViewFile && onViewFile(f)}
                                                    className={`flex items-center gap-1.5 px-2 py-1 rounded-md text-[11px] font-medium cursor-pointer transition-all border ${m.role === 'user'
                                                        ? 'bg-white/10 border-white/10 hover:bg-white/20 text-white'
                                                        : 'bg-brand-input border-brand-border hover:bg-brand-border text-gray-300'
                                                        }`}
                                                    title="View content"
                                                >
                                                    <FileText size={12} className={m.role === 'user' ? 'text-brand-cyan' : 'text-gray-400'} />
                                                    <span className="truncate max-w-[150px]">{f.name}</span>
                                                </div>
                                            ))}
                                        </div>
                                    )}

                                    <div className="prose prose-invert prose-sm max-w-none wrap-break-word prose-p:leading-relaxed prose-pre:bg-black/40 prose-pre:border prose-pre:border-brand-border">
                                        <ReactMarkdown
                                            remarkPlugins={[remarkGfm]}
                                            rehypePlugins={[
                                                [rehypeSanitize, {
                                                    ...defaultSchema,
                                                    attributes: {
                                                        ...defaultSchema.attributes,
                                                        img: [
                                                            ['src', /^(https?:\/\/|data:image\/)/],
                                                            'alt',
                                                            'title',
                                                            'width',
                                                            'height'
                                                        ]
                                                    },
                                                    protocols: {
                                                        ...defaultSchema.protocols,
                                                        src: ['http', 'https', 'data', 'blob']
                                                    }
                                                }]
                                            ]}
                                            urlTransform={(url) => url}
                                            components={{
                                                code({ node, inline, className, children, ...props }) {
                                                    const match = /language-(\w+)/.exec(className || '')
                                                    return !inline && match ? (
                                                        <div className="my-3 border border-brand-border rounded-lg bg-black/40 overflow-hidden relative group/code shadow-inner">
                                                            <div className="absolute top-2 right-2 z-10 opacity-0 group-hover/code:opacity-100 transition-opacity flex items-center gap-2 bg-brand-card/90 backdrop-blur-md border border-brand-border/50 rounded-md p-0.5 shadow-xs">
                                                                <div className="text-[10px] uppercase text-gray-500 font-bold px-1.5 select-none">
                                                                    {match[1]}
                                                                </div>
                                                                <div className="w-px h-3 bg-brand-border/50"></div>
                                                                <CopyButton text={String(children).replace(/\n$/, '')} label="Copy code" className="p-1!" />
                                                            </div>
                                                            <div className="overflow-x-auto p-3 pt-4">
                                                                <code className={`${className} block min-w-max`} {...props}>
                                                                    {children}
                                                                </code>
                                                            </div>
                                                        </div>
                                                    ) : (
                                                        <code className="bg-white/10 rounded-sm px-1.5 py-0.5 text-[11px] font-mono text-brand-cyan/90" {...props}>
                                                            {children}
                                                        </code>
                                                    )
                                                },
                                                pre: ({ node, ...props }) => <pre className="overflow-x-auto max-w-full" {...props} />,
                                                p: ({ node, ...props }) => <p className="mb-2.5 last:mb-0" {...props} />,
                                                a: ({ node, ...props }) => <a className="text-brand-cyan hover:underline decoration-brand-cyan/30 underline-offset-4" target="_blank" rel="noopener noreferrer" {...props} />,
                                                ul: ({ node, ...props }) => <ul className="list-disc list-outside mb-2.5 ml-4 space-y-1" {...props} />,
                                                ol: ({ node, ...props }) => <ol className="list-decimal list-outside mb-2.5 ml-4 space-y-1" {...props} />,
                                                li: ({ node, ...props }) => <li className="pl-1" {...props} />,
                                                h1: ({ node, ...props }) => <h1 className="text-base font-bold mb-3 text-white" {...props} />,
                                                h2: ({ node, ...props }) => <h2 className="text-sm font-bold mb-2 text-white" {...props} />,
                                                h3: ({ node, ...props }) => <h3 className="text-xs font-bold mb-1 text-white" {...props} />,
                                                blockquote: ({ node, ...props }) => <blockquote className="border-l-2 border-brand-cyan/30 pl-3 italic text-gray-400 my-2" {...props} />,
                                            }}
                                        >
                                            {isCollapsed ? m.content.slice(0, COLLAPSE_THRESHOLD) + '...' : m.content}
                                        </ReactMarkdown>
                                    </div>

                                    {/* Attachments Section (Generated Images) */}
                                    {m.attachments && m.attachments.length > 0 && (
                                        <div className="mt-3 flex flex-wrap gap-2">
                                            {m.attachments.map((att, idx) => (
                                                <div key={idx} className="flex items-center gap-2 bg-black/40 border border-brand-border rounded-md pl-2 pr-1 py-1 text-xs">
                                                    <div
                                                        className="flex items-center gap-1.5 text-gray-300 cursor-pointer hover:text-white"
                                                        onClick={() => onViewFile && onViewFile(att)}
                                                    >
                                                        {att.type === 'image' ? <ImageIcon size={14} className="text-brand-cyan" /> : <FileText size={14} className="text-gray-500" />}
                                                        <span className="truncate max-w-[150px]">{att.name || `Image ${idx + 1}`}</span>
                                                    </div>
                                                    <div className="h-3 w-px bg-white/10 mx-1"></div>
                                                    <a
                                                        href={att.url || att.content}
                                                        download={att.name || `generated_${idx}.png`}
                                                        className="p-1 hover:bg-white/10 rounded-md text-gray-400 hover:text-white transition-colors"
                                                        title="Download High-Res"
                                                        onClick={(e) => e.stopPropagation()}
                                                    >
                                                        <Download size={14} />
                                                    </a>
                                                </div>
                                            ))}
                                        </div>
                                    )}
                                    {m.role === 'assistant' && m.metadata && (
                                        <div className="mt-3 pt-2.5 border-t border-brand-border/40 flex items-center gap-3 text-[10px] text-gray-500 font-mono opacity-80">
                                            {m.metadata.tokens > 0 && (
                                                <span className="flex items-center gap-0.5">
                                                    <span className="opacity-50">tokens:</span> {m.metadata.tokens}
                                                </span>
                                            )}
                                            {m.metadata.latency > 0 && (
                                                <span className="flex items-center gap-0.5">
                                                    <span className="opacity-50">time:</span> {(m.metadata.latency / 1000).toFixed(1)}s
                                                </span>
                                            )}
                                            {m.metadata.cost != null && m.metadata.cost > 0 && (
                                                <span className={`flex items-center gap-0.5 ${getCostColorClass(m.metadata.cost)}`}>
                                                    <span className="opacity-50">cost:</span> ${m.metadata.cost.toFixed(6)}
                                                </span>
                                            )}
                                        </div>
                                    )}
                                    {m.role === 'assistant' && m.metadata?.toolCalls?.length > 0 && (
                                        <div className="mt-1.5 text-[10px] text-gray-500 font-mono opacity-80">
                                            {m.metadata.toolCalls.map((tc, idx) => (
                                                <div key={idx} className="truncate">
                                                    Searched via LM Studio MCP: {tc.tool}{tc.query ? ` ${tc.query}` : ''}
                                                </div>
                                            ))}
                                        </div>
                                    )}
                                </>
                            )}
                        </div>

                        {/* Copy/Collapse Buttons for Assistant (Right side) */}
                        {m.role === 'assistant' && (
                            <div className="opacity-0 group-hover:opacity-100 transition-opacity self-center ml-2 shrink-0 flex flex-col gap-1">
                                <CopyButton text={m.content} label="Copy message" />
                                {isLongMessage && (
                                    <button
                                        onClick={() => toggleCollapse(i)}
                                        className="p-1.5 hover:bg-white/10 rounded-md transition-colors text-gray-400 hover:text-white"
                                        title={isCollapsed ? "Expand message" : "Collapse message"}
                                    >
                                        {isCollapsed ? <ChevronDown size={14} /> : <ChevronUp size={14} />}
                                    </button>
                                )}
                            </div>
                        )}
                    </div>
                );
            })}

            {isLoading && <SkeletonLoader isImageModel={isImageModel} />}

            <div className="h-4" />
        </div>
    );
}
