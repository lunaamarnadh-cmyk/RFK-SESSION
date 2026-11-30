const express = require('express');
const fs = require('fs-extra');
const path = require('path');
const pino = require('pino');
const QRCode = require('qrcode');
const {
    default: makeWASocket,
    useMultiFileAuthState,
    delay,
    makeCacheableSignalKeyStore,
    Browsers
} = require('@whiskeysockets/baileys');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.static(path.join(__dirname, 'public')));
app.use(express.json());

function makeId(length = 8) {
    const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
    let result = '';
    for (let i = 0; i < length; i++) {
        result += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    return result;
}

app.get('/pair', async (req, res) => {
    const num = req.query.number;
    if (!num) return res.status(400).json({ error: 'Phone number is required' });

    const cleanNumber = num.replace(/[^0-9]/g, '');
    const sessionId = makeId();
    const tempDir = path.join(__dirname, 'temp', sessionId);

    try {
        const { state, saveCreds } = await useMultiFileAuthState(tempDir);
        const sock = makeWASocket({
            auth: {
                creds: state.creds,
                keys: makeCacheableSignalKeyStore(state.keys, pino({ level: 'silent' })),
            },
            printQRInTerminal: false,
            logger: pino({ level: 'silent' }),
            browser: Browsers.macOS('Chrome'),
        });

        if (!sock.authState.creds.registered) {
            await delay(1500);
            const code = await sock.requestPairingCode(cleanNumber);
            if (!res.headersSent) {
                res.json({ code });
            }
        }

        sock.ev.on('creds.update', saveCreds);

        sock.ev.on('connection.update', async (update) => {
            const { connection, lastDisconnect } = update;
            if (connection === 'open') {
                await delay(3000);
                const credsPath = path.join(tempDir, 'creds.json');
                if (fs.existsSync(credsPath)) {
                    const credsData = fs.readFileSync(credsPath);
                    const base64Session = 'RFK-BOT~' + credsData.toString('base64');

                    const userJid = sock.user.id.split(':')[0] + '@s.whatsapp.net';
                    await sock.sendMessage(userJid, {
                        text: `*RFK-BOT SESSION ID*\n\n\`\`\`${base64Session}\`\`\`\n\n_ഈ കോഡ് ആരുമായും പങ്കുവെക്കരുത്!_`
                    });
                }
                await delay(2000);
                await sock.ws.close();
                fs.removeSync(tempDir);
            } else if (
                connection === 'close' &&
                lastDisconnect?.error?.output?.statusCode !== 401
            ) {
                fs.removeSync(tempDir);
            }
        });
    } catch (err) {
        fs.removeSync(tempDir);
        if (!res.headersSent) {
            res.status(500).json({ error: 'Failed to generate pairing code' });
        }
    }
});

app.get('/qr', async (req, res) => {
    const sessionId = makeId();
    const tempDir = path.join(__dirname, 'temp', sessionId);

    try {
        const { state, saveCreds } = await useMultiFileAuthState(tempDir);
        const sock = makeWASocket({
            auth: state,
            printQRInTerminal: false,
            logger: pino({ level: 'silent' }),
            browser: Browsers.macOS('Safari'),
        });

        sock.ev.on('creds.update', saveCreds);

        sock.ev.on('connection.update', async (update) => {
            const { connection, qr } = update;

            if (qr && !res.headersSent) {
                const qrImage = await QRCode.toDataURL(qr);
                res.json({ qr: qrImage });
            }

            if (connection === 'open') {
                await delay(3000);
                const credsPath = path.join(tempDir, 'creds.json');
                if (fs.existsSync(credsPath)) {
                    const credsData = fs.readFileSync(credsPath);
                    const base64Session = 'RFK-BOT~' + credsData.toString('base64');

                    const userJid = sock.user.id.split(':')[0] + '@s.whatsapp.net';
                    await sock.sendMessage(userJid, {
                        text: `*RFK-BOT SESSION ID*\n\n\`\`\`${base64Session}\`\`\`\n\n_ഈ കോഡ് ആരുമായും പങ്കുവെക്കരുത്!_`
                    });
                }
                await delay(2000);
                await sock.ws.close();
                fs.removeSync(tempDir);
            }
        });
    } catch (err) {
        fs.removeSync(tempDir);
        if (!res.headersSent) {
            res.status(500).json({ error: 'QR generation failed' });
        }
    }
});

app.listen(PORT, () => {
    console.log(`RFK-BOT Session Server running on port ${PORT}`);
});
