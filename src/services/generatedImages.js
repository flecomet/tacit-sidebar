export const INLINE_IMAGE = /!\[[^\]]*\]\(data:(image\/[\w.+-]+);base64,([A-Za-z0-9+/=]+)\)/g;

/**
 * Generated images are kept in the reply as base64 text, which a provider would count as text: about 174,000 tokens
 * for one image. OpenRouter ignores an image part in an assistant message, so the image goes with the next question.
 */
export const generatedImagesToFiles = (messages, acceptsImages = true) => {
    let waiting = [];
    return messages.map(message => {
        if (message.role === 'assistant' && typeof message.content === 'string') {
            const images = [...message.content.matchAll(INLINE_IMAGE)];
            if (!images.length) return message;
            if (acceptsImages) waiting.push(...images.map(([, type, data]) => ({
                type: 'image',
                name: type === 'image/jpeg' ? 'generated_image.jpg' : 'generated_image.png',
                content: `data:${type};base64,${data}`,
            })));
            return { ...message, content: message.content.replace(INLINE_IMAGE, '').trim() || '[Generated image]' };
        }
        if (message.role !== 'user' || !waiting.length) return message;
        const files = [...waiting, ...(message.files || [])];
        waiting = [];
        return { ...message, files };
    });
};
