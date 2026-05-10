const express = require('express');
const cors = require('cors');
const path = require('path');
const fs = require('fs');
const { exec: execPromise } = require('util');
const execAsync = require('util').promisify(require('child_process').exec);
const os = require('os');

// Automatic Binary Management
const ffmpeg = require('@ffmpeg-installer/ffmpeg');
const ytdlp = require('yt-dlp-exec');
const PORT = 3000;

const logStream = fs.createWriteStream(path.join(__dirname, 'server.log'), { flags: 'a' });
function log(msg) {
    const time = new Date().toISOString();
    const entry = `[${time}] ${msg}\n`;
    console.log(entry);
    logStream.write(entry);
}

// Flexible FFmpeg Path: Use environment variable, auto-installer path, or default to 'ffmpeg'
const FFMPEG_PATH = process.env.FFMPEG_PATH || ffmpeg.path;
log(`Using FFmpeg at: ${FFMPEG_PATH}`);

const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname)));

// Get video information
app.get('/api/info', (req, res) => {
    const videoUrl = req.query.url;
    log(`Received request for URL: ${videoUrl}`);
    
    if (!videoUrl) {
        return res.status(400).json({ error: 'URL is required' });
    }

    // Command to get JSON metadata
    const command = `yt-dlp --ffmpeg-location "${FFMPEG_PATH}" -j --no-playlist "${videoUrl}"`;
    log(`Executing: ${command}`);

    exec(command, { timeout: 30000 }, (error, stdout, stderr) => {
        if (error) {
            log(`exec error: ${error}`);
            log(`stderr: ${stderr}`);
            return res.status(500).json({ error: 'Không thể lấy thông tin video. Hãy đảm bảo URL chính xác hoặc thử lại sau.' });
        }

        try {
            const info = JSON.parse(stdout);
            
            // Extract relevant info
            const result = {
                title: info.title,
                thumbnail: info.thumbnail,
                duration: info.duration,
                uploader: info.uploader,
                formats: info.formats
                    .filter(f => f.vcodec !== 'none' || f.acodec !== 'none') // Filter out some empty formats
                    .map(f => ({
                        format_id: f.format_id,
                        ext: f.ext,
                        resolution: f.resolution || (f.width && f.height ? `${f.width}x${f.height}` : 'audio only'),
                        filesize: f.filesize || f.filesize_approx,
                        quality: f.quality,
                        url: f.url,
                        note: f.format_note
                    }))
                    .sort((a, b) => (b.quality || 0) - (a.quality || 0))
            };

            res.json(result);
        } catch (e) {
            console.error(`Parse error: ${e}`);
            res.status(500).json({ error: 'Failed to parse video information.' });
        }
    });
});

// Proxy endpoint to stream video using yt-dlp
app.get('/api/proxy', async (req, res) => {
    const pageUrl = req.query.pageUrl;
    const formatId = req.query.formatId;
    const fileName = req.query.name || 'video.mp4';

    if (!pageUrl || !formatId) {
        return res.status(400).send('pageUrl and formatId are required');
    }

    log(`Processing high-quality download: ${pageUrl} (format: ${formatId})`);

    // Create a temporary file path with a unique ID
    const tempId = Date.now();
    const tempBase = path.join(os.tmpdir(), `dl_${tempId}`);
    // We specify the template so yt-dlp uses this exact path
    const tempFile = `${tempBase}.mp4`;

    try {
        // Optimization: Prefer bestaudio[ext=m4a] because it is already AAC, 
        // which avoids the slow recoding process and allows instant merging.
        let formatSpec = formatId;
        if (!formatId.includes('audio') && !formatId.includes('best')) {
            formatSpec = `${formatId}+bestaudio[ext=m4a]/bestaudio/best`;
        }

        // --merge-output-format mp4: ensures it's always mp4
        // No recoding needed if we get m4a (AAC) audio!
        const command = `yt-dlp --ffmpeg-location "${FFMPEG_PATH}" -f "${formatSpec}" --merge-output-format mp4 -o "${tempFile}" "${pageUrl}"`;
        log(`Running optimized command: ${command}`);

        // Increase timeout to 5 minutes for high-res merging
        await execAsync(command, { timeout: 300000 });

        if (fs.existsSync(tempFile)) {
            log(`Serving merged file: ${tempFile}`);
            res.download(tempFile, fileName, (err) => {
                if (err) log(`Error sending file: ${err}`);
                fs.unlink(tempFile, (uErr) => { if (uErr) log(`Cleanup error: ${uErr}`); });
            });
        } else {
            // Check if it created an mkv instead (yt-dlp sometimes ignores merge format if codecs incompatible)
            const mkvFile = `${tempBase}.mkv`;
            const webmFile = `${tempBase}.webm`;
            const actualFile = fs.existsSync(mkvFile) ? mkvFile : (fs.existsSync(webmFile) ? webmFile : null);

            if (actualFile) {
                log(`Serving fallback file: ${actualFile}`);
                res.download(actualFile, fileName.replace('.mp4', path.extname(actualFile)), (err) => {
                    if (err) log(`Error sending fallback: ${err}`);
                    fs.unlink(actualFile, () => {});
                });
            } else {
                throw new Error('yt-dlp failed to create the output file.');
            }
        }

    } catch (error) {
        log(`Proxy Error: ${error.message}`);
        res.status(500).send(`Lỗi hệ thống: ${error.message}`);
    }
});

app.listen(PORT, () => {
    log(`Server is running at http://localhost:${PORT}`);
});
