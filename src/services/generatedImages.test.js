import { describe, expect, it } from 'vitest';
import { generatedImagesToFiles } from './generatedImages';

const image = (data, type = 'png') => `![Generated Image](data:image/${type};base64,${data})`;

describe('generatedImagesToFiles', () => {
    it('moves a generated image to the next user message', () => {
        expect(generatedImagesToFiles([
            { role: 'user', content: 'Draw a circle' },
            { role: 'assistant', content: `Done.\n\n${image('QUJD')}` },
            { role: 'user', content: 'Make it blue' },
        ])).toEqual([
            { role: 'user', content: 'Draw a circle' },
            { role: 'assistant', content: 'Done.' },
            { role: 'user', content: 'Make it blue', files: [{ type: 'image', name: 'generated_image.png', content: 'data:image/png;base64,QUJD' }] },
        ]);
    });

    it('keeps a reply that was only an image, and the files of the next message', () => {
        const attached = { type: 'text', name: 'a.md', content: 'x' };
        const [reply, next] = generatedImagesToFiles([
            { role: 'assistant', content: `\n\n${image('QUJD', 'jpeg')}` },
            { role: 'user', content: 'Use this text', files: [attached] },
        ]);
        expect(reply.content).toBe('[Generated image]');
        expect(next.files).toEqual([{ type: 'image', name: 'generated_image.jpg', content: 'data:image/jpeg;base64,QUJD' }, attached]);
    });

    it('sends each image once, with the message that follows it', () => {
        const messages = generatedImagesToFiles([
            { role: 'assistant', content: image('QQ==') }, { role: 'user', content: 'again' },
            { role: 'assistant', content: image('Qg==') }, { role: 'user', content: 'and again' },
        ]);
        expect(messages.map(m => m.files?.map(f => f.content.split(',')[1]))).toEqual([undefined, ['QQ=='], undefined, ['Qg==']]);
    });

    it('leaves the image out for a model that reads only text', () => {
        const messages = generatedImagesToFiles([{ role: 'assistant', content: image('QUJD') }, { role: 'user', content: 'Thanks' }], false);
        expect(messages).toEqual([{ role: 'assistant', content: '[Generated image]' }, { role: 'user', content: 'Thanks' }]);
    });

    it('returns other messages unchanged', () => {
        const messages = [{ role: 'user', content: image('QUJD') }, { role: 'assistant', content: 'See ![x](https://example.test/x.png)' }];
        expect(generatedImagesToFiles(messages)).toEqual(messages);
    });
});
