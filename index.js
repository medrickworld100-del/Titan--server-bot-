const {
  default: makeWASocket,
  useMultiFileAuthState,
  DisconnectReason,
  fetchLatestBaileysVersion
} = require('@whiskeysockets/baileys');
const pino = require('pino');
const fs = require('fs');

const PHONE_NUMBER = '243894297658';
const ADMIN_JID = '243894297658@s.whatsapp.net';
const DB_FILE = './servers.json';
const COOLDOWN_FILE = './cooldowns.json';
const COOLDOWN_HOURS = 24;

if (!fs.existsSync(DB_FILE)) {
  fs.writeFileSync(DB_FILE, JSON.stringify({ vless: [], vmess: [], trojan: [], ssh: [] }, null, 2));
}
if (!fs.existsSync(COOLDOWN_FILE)) {
  fs.writeFileSync(COOLDOWN_FILE, JSON.stringify({}, null, 2));
}

function readDB() {
  return JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
}

function writeDB(data) {
  fs.writeFileSync(DB_FILE, JSON.stringify(data, null, 2));
}

function takeServer(type) {
  const data = readDB();
  if (!data[type] || data[type].length === 0) return null;
  const server = data[type].shift();
  writeDB(data);
  return server;
}

function canRequest(userJid) {
  const cooldowns = JSON.parse(fs.readFileSync(COOLDOWN_FILE, 'utf8'));
  const lastTime = cooldowns[userJid];
  if (!lastTime) return { allowed: true };
  const diffMs = Date.now() - lastTime;
  const limitMs = COOLDOWN_HOURS * 60 * 60 * 1000;
  if (diffMs >= limitMs) return { allowed: true };
  const remainingMin = Math.ceil((limitMs - diffMs) / 60000);
  const hours = Math.floor(remainingMin / 60);
  const mins = remainingMin % 60;
  return { allowed: false, waitText: `${hours}h ${mins}min` };
}

function markRequested(userJid) {
  const cooldowns = JSON.parse(fs.readFileSync(COOLDOWN_FILE, 'utf8'));
  cooldowns[userJid] = Date.now();
  fs.writeFileSync(COOLDOWN_FILE, JSON.stringify(cooldowns, null, 2));
}

async function startBot() {
  const { state, saveCreds } = await useMultiFileAuthState('./session');
  const { version } = await fetchLatestBaileysVersion();

  const sock = makeWASocket({
    version,
    logger: pino({ level: 'silent' }),
    auth: state,
    browser: ['Ubuntu', 'Chrome', '20.0.04']
  });

  if (!sock.authState.creds.registered) {
    setTimeout(async () => {
      try {
        const code = await sock.requestPairingCode(PHONE_NUMBER);
        console.log(`\n==================================================`);
        console.log(`CODE DE JUMELAGE TITAN SERVER BOT : ${code}`);
        console.log(`==================================================\n`);
      } catch (err) {
        console.error('Erreur code de jumelage :', err.message);
      }
    }, 3000);
  }

  sock.ev.on('creds.update', saveCreds);

  sock.ev.on('connection.update', ({ connection, lastDisconnect }) => {
    if (connection === 'close') {
      const code = lastDisconnect?.error?.output?.statusCode;
      if (code !== DisconnectReason.loggedOut) {
        startBot();
      } else {
        console.log('Session déconnectée. Supprimez le dossier session et redémarrez.');
      }
    } else if (connection === 'open') {
      console.log('TITAN SERVER BOT EST EN LIGNE SUR +243 894 297 658 !');
    }
  });

  sock.ev.on('messages.upsert', async ({ messages }) => {
    const msg = messages[0];
    if (!msg.message || msg.key.fromMe) return;

    const from = msg.key.remoteJid;
    const sender = msg.key.participant || from;
    const isAdmin = sender === ADMIN_JID || from === ADMIN_JID;

    const rawText = (
      msg.message.conversation ||
      msg.message.extendedTextMessage?.text ||
      ''
    ).trim();

    const lowerText = rawText.toLowerCase();

    // --- COMMANDES ADMIN POUR RECHARGER LE STOCK SUR WHATSAPP ---
    // Exemple : !add vless vless://... (supporte plusieurs lignes d'un coup)
    if (isAdmin && lowerText.startsWith('!add ')) {
      const lines = rawText.split('\n');
      const headerParts = lines[0].trim().split(/\s+/);
      const type = (headerParts[1] || '').toLowerCase();

      if (!['vless', 'vmess', 'trojan', 'ssh'].includes(type)) {
        await sock.sendMessage(from, {
          text: 'Format invalide. Utilisez :\n!add vless vless://...\nOu :\n!add ssh\nHost: ...\nUser: ...'
        });
        return;
      }

      const db = readDB();
      if (type === 'ssh') {
        const sshBlock = rawText.replace(/^!add\s+ssh\s*/i, '').trim();
        if (!sshBlock) {
          await sock.sendMessage(from, { text: 'Collez les infos SSH après !add ssh' });
          return;
        }
        db.ssh.push(sshBlock);
        writeDB(db);
        await sock.sendMessage(from, { text: `1 compte SSH ajouté. Stock SSH : ${db.ssh.length}` });
      } else {
        const firstLineRest = headerParts.slice(2).join(' ').trim();
        const extraLines = lines.slice(1).map(l => l.trim()).filter(Boolean);
        const items = [firstLineRest, ...extraLines].filter(Boolean);

        if (items.length === 0) {
          await sock.sendMessage(from, { text: `Collez au moins un lien ${type.toUpperCase()}.` });
          return;
        }
        db[type].push(...items);
        writeDB(db);
        await sock.sendMessage(from, {
          text: `${items.length} serveur(s) ${type.toUpperCase()} ajouté(s). Stock actuel : ${db[type].length}`
        });
      }
      return;
    }

    if (isAdmin && lowerText === '!stock') {
      const db = readDB();
      await sock.sendMessage(from, {
        text: `*STOCK TITAN SERVER BOT*\n• VLESS : ${db.vless.length}\n• VMess : ${db.vmess.length}\n• Trojan : ${db.trojan.length}\n• SSH : ${db.ssh.length}`
      });
      return;
    }

    if (isAdmin && lowerText.startsWith('!clear ')) {
      const type = lowerText.replace('!clear ', '').trim();
      const db = readDB();
      if (db[type]) {
        db[type] = [];
        writeDB(db);
        await sock.sendMessage(from, { text: `Stock ${type.toUpperCase()} vidé.` });
      }
      return;
    }

    // --- MENU UTILISATEUR ---
    if (lowerText === '!menu' || lowerText === '!aide' || lowerText === '!help' || lowerText === '!serveur') {
      const db = readDB();
      const menu =
        `*TITAN SERVER BOT*\n\n` +
        `Tapez une commande pour recevoir votre serveur gratuit :\n` +
        `• *!vless* (${db.vless.length} dispo)\n` +
        `• *!vmess* (${db.vmess.length} dispo)\n` +
        `• *!trojan* (${db.trojan.length} dispo)\n` +
        `• *!ssh* (${db.ssh.length} dispo)\n\n` +
        `_Limite : 1 serveur par 24h par utilisateur._`;
      await sock.sendMessage(from, { text: menu });
      return;
    }

    // --- DISTRIBUTION DE SERVEUR ---
    const cmd = lowerText.replace('!', '');
    if (['vless', 'vmess', 'trojan', 'ssh'].includes(cmd)) {
      if (!isAdmin) {
        const check = canRequest(sender);
        if (!check.allowed) {
          await sock.sendMessage(from, {
            text: `Vous avez déjà reçu un serveur aujourd'hui. Réessayez dans *${check.waitText}*.`
          });
          return;
        }
      }

      const config = takeServer(cmd);
      if (!config) {
        await sock.sendMessage(from, {
          text: `Stock *${cmd.toUpperCase()}* épuisé pour le moment. Patientez jusqu'au prochain rechargement.`
        });
        return;
      }

      if (!isAdmin) {
        markRequested(sender);
      }

      await sock.sendMessage(from, {
        text: `*TITAN SERVER - ${cmd.toUpperCase()}*\n\n${config}\n\n_Bon surf avec Titan Server Bot !_ `
      });
    }
  });
}

startBot();
