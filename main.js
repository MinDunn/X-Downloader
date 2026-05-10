document.addEventListener('DOMContentLoaded', () => {
    const videoUrlInput = document.getElementById('video-url');
    const fetchBtn = document.getElementById('fetch-btn');
    const loading = document.getElementById('loading');
    const resultSection = document.getElementById('result-section');
    const videoThumbnail = document.getElementById('video-thumbnail');
    const videoTitle = document.getElementById('video-title');
    const videoAuthor = document.getElementById('video-author');
    const formatList = document.getElementById('format-list');

    fetchBtn.addEventListener('click', async () => {
        const url = videoUrlInput.value.trim();
        if (!url) {
            alert('Vui lòng nhập URL video!');
            return;
        }

        // Reset UI
        loading.classList.remove('hidden');
        resultSection.classList.add('hidden');
        formatList.innerHTML = '';

        try {
            console.log(`Fetching info for: ${url}`);
            const response = await fetch(`/api/info?url=${encodeURIComponent(url)}`);
            console.log('Response received:', response.status);
            
            const text = await response.text();
            console.log('Response text:', text);
            
            const data = JSON.parse(text);

            if (data.error) {
                alert(data.error);
                loading.classList.add('hidden');
                return;
            }

            // Display results
            console.log('Rendering results...');
            videoTitle.textContent = data.title || 'Không có tiêu đề';
            videoAuthor.textContent = `Tác giả: ${data.uploader || 'Không rõ'}`;
            videoThumbnail.src = data.thumbnail || '';

            // Sort and filter formats
            console.log('Processing formats...');
            if (!data.formats || !Array.isArray(data.formats)) {
                throw new Error('Dữ liệu định dạng video không hợp lệ.');
            }

            // Remove duplicates and group formats
            const seenRes = new Set();
            const videoWithAudio = [];
            const videoOnly = [];
            const audioOnly = [];

            data.formats.forEach(f => {
                if (!f.url) return;
                
                const hasVideo = f.vcodec !== 'none';
                const hasAudio = f.acodec !== 'none';
                const resolution = f.resolution || (f.width ? `${f.width}x${f.height}` : 'N/A');

                // Deduplicate based on resolution, audio presence, and extension
                const key = `${resolution}-${hasAudio}-${f.ext}`;
                if (seenRes.has(key)) return;
                seenRes.add(key);

                if (hasVideo && hasAudio) {
                    videoWithAudio.push(f);
                } else if (hasVideo) {
                    // Even if it says "video only", with FFmpeg we can now merge best audio automatically!
                    // So we move it to videoWithAudio if it's high res
                    if (parseInt(resolution) >= 1080) {
                        videoWithAudio.push(f);
                    } else {
                        videoOnly.push(f);
                    }
                } else if (hasAudio) {
                    audioOnly.push(f);
                }
            });

            // Sort video by resolution (descending)
            const sortRes = (a, b) => {
                const resA = parseInt(a.resolution) || 0;
                const resB = parseInt(b.resolution) || 0;
                return resB - resA;
            };

            videoWithAudio.sort(sortRes);
            videoOnly.sort(sortRes);

            formatList.innerHTML = '';

            // 1. Video + Audio (Recommended)
            if (videoWithAudio.length > 0) {
                const title = document.createElement('h3');
                title.textContent = '🎬 VIDEO + AUDIO (🔊 Có tiếng)';
                formatList.appendChild(title);

                videoWithAudio.forEach(format => {
                    formatList.appendChild(createFormatItem(format, data.title, url, 'video_audio'));
                });
            }

            // 2. Video Only (No sound)
            if (videoOnly.length > 0) {
                const title = document.createElement('h3');
                title.textContent = '🔇 CHỈ CÓ HÌNH (Không có tiếng)';
                formatList.appendChild(title);

                videoOnly.slice(0, 8).forEach(format => {
                    formatList.appendChild(createFormatItem(format, data.title, url, 'video_only'));
                });
            }

            // 3. Audio Only
            if (audioOnly.length > 0) {
                const title = document.createElement('h3');
                title.textContent = '🎵 CHỈ CÓ TIẾNG (MP3)';
                formatList.appendChild(title);

                audioOnly.slice(0, 5).forEach(format => {
                    formatList.appendChild(createFormatItem(format, data.title, url, 'audio_only'));
                });
            }

            console.log('Hiding loading spinner...');
            loading.classList.add('hidden');
            resultSection.classList.remove('hidden');
            
            // Scroll to results
            resultSection.scrollIntoView({ behavior: 'smooth' });

        } catch (error) {
            console.error('Render/Fetch error:', error);
            alert('Đã xảy ra lỗi: ' + error.message);
            loading.classList.add('hidden');
        }
    });

    function createFormatItem(format, title, pageUrl, type) {
        const item = document.createElement('a');
        const isAudio = type === 'audio_only';
        const ext = isAudio ? 'mp3' : format.ext;
        // Use pageUrl and formatId instead of direct CDN url
        const proxyUrl = `/api/proxy?pageUrl=${encodeURIComponent(pageUrl)}&formatId=${encodeURIComponent(format.format_id)}&name=${encodeURIComponent(title || 'download')}.${ext}`;
        item.href = proxyUrl;
        item.target = '_blank';
        item.className = 'format-item';
        
        let sizeStr = '';
        if (format.filesize) {
            sizeStr = `(${(format.filesize / (1024 * 1024)).toFixed(1)} MB)`;
        }

        const res = format.resolution || (format.width ? `${format.width}x${format.height}` : 'N/A');

        item.innerHTML = `
            <span class="res">${isAudio ? 'Âm thanh' : res}</span>
            <span class="ext">${isAudio ? 'MP3/M4A' : format.ext.toUpperCase()} ${sizeStr}</span>
            <span style="font-size: 0.7rem; color: var(--text-muted); margin-top: 5px;">
                ${type === 'video_audio' ? '🔊 Đầy đủ' : type === 'video_only' ? '🔇 Chỉ hình' : '🎵 Nhạc'}
            </span>
        `;

        item.addEventListener('click', () => {
            if (type === 'video_audio') {
                const originalText = item.innerHTML;
                item.innerHTML = '<span class="res">🚀 Đang xử lý...</span><span class="ext">Vui lòng đợi trong giây lát</span>';
                item.style.pointerEvents = 'none';
                item.style.opacity = '0.7';
                
                // Restore after some time (usually when download starts, but we can't detect it easily)
                setTimeout(() => {
                    item.innerHTML = originalText;
                    item.style.pointerEvents = 'auto';
                    item.style.opacity = '1';
                }, 10000);
            }
        });

        return item;
    }

    // Allow Enter key to trigger fetch
    videoUrlInput.addEventListener('keypress', (e) => {
        if (e.key === 'Enter') {
            fetchBtn.click();
        }
    });
});
