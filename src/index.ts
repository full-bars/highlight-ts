import { 
    Client, 
    GatewayIntentBits, 
    EmbedBuilder, 
    PermissionsBitField, 
    REST, 
    Routes, 
    SlashCommandBuilder, 
    ChannelType, 
    Collection,
    Events,
    ChatInputCommandInteraction,
    AutocompleteInteraction,
    TextChannel,
    NewsChannel,
    VoiceChannel,
    StageChannel,
    PublicThreadChannel,
    PrivateThreadChannel,
    ThreadChannel
} from 'discord.js';
import fs from 'fs';
import { GoogleGenerativeAI } from "@google/generative-ai";
import * as dotenv from 'dotenv';
import { UserData, UserProfile, Keyword } from './types';

dotenv.config();

const client = new Client({
    intents: [
        GatewayIntentBits.Guilds,
        GatewayIntentBits.GuildMessages,
        GatewayIntentBits.MessageContent,
        GatewayIntentBits.DirectMessages,
        GatewayIntentBits.GuildPresences,
        GatewayIntentBits.GuildMembers,
        GatewayIntentBits.GuildMessageTyping
    ]
});

// Initialize Gemini AI
const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY || '');
const model = genAI.getGenerativeModel({ model: "gemini-1.5-flash" });

const DATA_FILE = 'keywords.json';

// Types for activity tracking
interface Activity {
    channelId: string;
    timestamp: number;
}

const recentMessages = new Collection<string, Activity>();
const recentTypers = new Collection<string, Activity>();

let userData: UserData = { users: {}, stats: {} };

// Load data
if (fs.existsSync(DATA_FILE)) {
    try {
        userData = JSON.parse(fs.readFileSync(DATA_FILE, 'utf-8'));
    } catch (e) {
        console.error("Error loading keywords.json:", e);
    }
}

function saveData() {
    fs.writeFileSync(DATA_FILE, JSON.stringify(userData, null, 2));
}

// --- SLASH COMMANDS DEFINITION ---
const keywordCommand = new SlashCommandBuilder()
    .setName('keyword')
    .setDescription('Manage your keywords')
    .addSubcommand(sub => sub
        .setName('add')
        .setDescription('Add a keyword')
        .addStringOption(opt => opt.setName('keyword').setDescription('Keyword to track').setRequired(true))
        .addChannelOption(opt => opt.setName('channel').setDescription('Select a channel from the list').addChannelTypes(
            ChannelType.GuildText, 
            ChannelType.GuildAnnouncement, 
            ChannelType.GuildVoice, 
            ChannelType.GuildStageVoice, 
            ChannelType.PublicThread, 
            ChannelType.PrivateThread, 
            ChannelType.AnnouncementThread,
            ChannelType.GuildForum,
            ChannelType.GuildMedia
        ))
        .addStringOption(opt => opt.setName('channel_id').setDescription('OR paste a channel ID directly if it won\'t show up in the list'))
        .addStringOption(opt => opt.setName('ai_context').setDescription('AI filtering (e.g., "only actual emergency reports")'))
        .addStringOption(opt => opt.setName('mode').setDescription('Matching mode').addChoices(
            { name: 'Strict (Whole Word)', value: 'strict' },
            { name: 'Loose (Anywhere)', value: 'loose' },
            { name: 'Exact (Case Sensitive)', value: 'exact' }
        ))
        .addIntegerOption(opt => opt.setName('cooldown').setDescription('Cooldown in minutes')))
    .addSubcommand(sub => sub
        .setName('remove')
        .setDescription('Remove a keyword')
        .addStringOption(opt => opt.setName('keyword').setDescription('Keyword to remove').setRequired(true).setAutocomplete(true))
        .addChannelOption(opt => opt.setName('channel').setDescription('Channel setting it was saved with'))
        .addStringOption(opt => opt.setName('channel_id').setDescription('OR paste a channel ID if it was saved with one')))
    .addSubcommand(sub => sub
        .setName('list')
        .setDescription('List your keywords'));

const settingsCommand = new SlashCommandBuilder()
    .setName('settings')
    .setDescription('Bot settings')
    .addSubcommand(sub => sub
        .setName('snooze')
        .setDescription('Snooze notifications')
        .addIntegerOption(opt => opt.setName('minutes').setDescription('Minutes to snooze').setRequired(true)))
    .addSubcommand(sub => sub
        .setName('ignore_user')
        .setDescription('Ignore alerts from a user')
        .addUserOption(opt => opt.setName('user').setDescription('User to ignore').setRequired(true)))
    .addSubcommand(sub => sub
        .setName('ignore_channel')
        .setDescription('Ignore alerts from a channel')
        .addChannelOption(opt => opt.setName('channel').setDescription('Select a channel from the list').addChannelTypes(
            ChannelType.GuildText, 
            ChannelType.GuildAnnouncement, 
            ChannelType.GuildVoice, 
            ChannelType.GuildStageVoice, 
            ChannelType.PublicThread, 
            ChannelType.PrivateThread, 
            ChannelType.AnnouncementThread,
            ChannelType.GuildForum,
            ChannelType.GuildMedia
        ))
        .addStringOption(opt => opt.setName('channel_id').setDescription('OR paste a channel ID directly')))
    .addSubcommand(sub => sub
        .setName('view')
        .setDescription('View your ignore lists and snooze status'));

const statsCommand = new SlashCommandBuilder()
    .setName('stats')
    .setDescription('View your highlight statistics');

const statusCommand = new SlashCommandBuilder()
    .setName('status')
    .setDescription('Check bot health and uptime');

const helpCommand = new SlashCommandBuilder()
    .setName('help')
    .setDescription('Detailed guide on how to use Highlight Bot');

const commands = [keywordCommand, settingsCommand, statsCommand, statusCommand, helpCommand].map(c => c.toJSON());

const rest = new REST({ version: '10' }).setToken(process.env.TOKEN || '');

client.once(Events.ClientReady, async () => {
    console.log(`Logged in as ${client.user?.tag}!`);
    
    if (process.env.REFRESH_COMMANDS === 'true') {
        try {
            console.log('--- COMMAND REFRESH INITIATED ---');
            for (const [id, guild] of client.guilds.cache) {
                try {
                    await rest.put(Routes.applicationGuildCommands(client.user!.id, guild.id), { body: [] });
                } catch (e) {}
            }
            await rest.put(Routes.applicationCommands(client.user!.id), { body: commands });
            console.log('Global commands successfully reloaded.');
        } catch (e) { 
            console.error('Command refresh failed:', e); 
        }
    }
});

// --- HELPER FUNCTIONS ---
function getUser(userId: string): UserProfile {
    if (!userData.users[userId]) {
        userData.users[userId] = {
            keywords: [],
            settings: { snoozeUntil: null, ignoredUsers: [], ignoredChannels: [] },
            stats: {}
        };
    }
    return userData.users[userId];
}

function getMatchRegex(keyword: string, mode: string): RegExp {
    switch (mode) {
        case 'loose': return new RegExp(keyword, 'i');
        case 'exact': return new RegExp(`\\b${keyword}\\b`);
        default: return new RegExp(`\\b${keyword}\\b`, 'i');
    }
}

async function checkAIRelevance(messageContent: string, userContext: string): Promise<boolean> {
    const prompt = `You are a filter agent for a keyword notification bot. 
    A user is tracking a keyword and has specified this filtering context: "${userContext}"
    Message content: "${messageContent}"
    Answer ONLY with "YES" or "NO".`;

    try {
        const result = await model.generateContent(prompt);
        const text = result.response.text().trim().toUpperCase();
        return text.includes("YES");
    } catch (error) {
        console.error("AI check error:", error);
        return true; 
    }
}

// --- INTERACTION HANDLING ---
client.on(Events.InteractionCreate, async interaction => {
    if (interaction.isAutocomplete()) {
        const i = interaction as AutocompleteInteraction;
        if (i.commandName === 'keyword') {
            const focusedOption = i.options.getFocused(true);
            if (focusedOption.name === 'keyword') {
                const u = getUser(i.user.id);
                const choices = u.keywords.map(k => k.keyword);
                const filtered = choices.filter(choice => choice.startsWith(focusedOption.value.toLowerCase())).slice(0, 25);
                await i.respond(filtered.map(choice => ({ name: choice, value: choice })));
            }
        }
        return;
    }

    if (!interaction.isChatInputCommand()) return;
    const i = interaction as ChatInputCommandInteraction;
    const u = getUser(i.user.id);

    if (i.commandName === 'keyword') {
        const sub = i.options.getSubcommand();
        if (sub === 'add') {
            const kw = i.options.getString('keyword', true).toLowerCase();
            const ch = i.options.getChannel('channel');
            const chId = i.options.getString('channel_id') || ch?.id || null;
            const aiContext = i.options.getString('ai_context');
            const mode = (i.options.getString('mode') as 'strict' | 'loose' | 'exact') || 'strict';
            const cooldown = i.options.getInteger('cooldown') || 0;

            if (u.keywords.some(k => k.keyword === kw && k.channelId === chId)) {
                return i.reply({ content: 'Keyword already exists.', ephemeral: true });
            }

            u.keywords.push({ keyword: kw, channelId: chId, aiContext: aiContext || undefined, mode, cooldown, lastTriggered: 0 });
            saveData();
            await i.reply({ content: `Added **${kw}**${chId ? ` in <#${chId}>` : ''}.`, ephemeral: true });
        } 
        else if (sub === 'remove') {
            const kw = i.options.getString('keyword', true).toLowerCase();
            const ch = i.options.getChannel('channel');
            const chId = i.options.getString('channel_id') || ch?.id || null;
            const startLen = u.keywords.length;
            u.keywords = u.keywords.filter(k => !(k.keyword === kw && k.channelId === chId));
            if (u.keywords.length < startLen) {
                saveData();
                await i.reply({ content: `Removed **${kw}**.`, ephemeral: true });
            } else {
                await i.reply({ content: 'Keyword not found.', ephemeral: true });
            }
        }
        else if (sub === 'list') {
            if (!u.keywords.length) return i.reply({ content: 'No keywords.', ephemeral: true });
            const list = u.keywords.map(k => `- **${k.keyword}** [${k.mode}]${k.channelId ? ` in <#${k.channelId}>` : ''}`).join('\n');
            const embed = new EmbedBuilder().setTitle('Your Keywords').setDescription(list).setColor(0x5865F2);
            await i.reply({ embeds: [embed], ephemeral: true });
        }
    }

    else if (i.commandName === 'settings') {
        const sub = i.options.getSubcommand();
        if (sub === 'snooze') {
            const mins = i.options.getInteger('minutes', true);
            u.settings.snoozeUntil = Date.now() + (mins * 60000);
            saveData();
            await i.reply({ content: `Snoozed for ${mins}m.`, ephemeral: true });
        }
        else if (sub === 'ignore_channel') {
            const ch = i.options.getChannel('channel');
            const chId = i.options.getString('channel_id') || ch?.id;
            if (!chId) return i.reply({ content: 'Select a channel or ID.', ephemeral: true });
            if (!u.settings.ignoredChannels.includes(chId)) {
                u.settings.ignoredChannels.push(chId);
                saveData();
            }
            await i.reply({ content: `Ignoring <#${chId}>.`, ephemeral: true });
        }
        else if (sub === 'view') {
            const snoozed = u.settings.snoozeUntil && u.settings.snoozeUntil > Date.now();
            const channels = u.settings.ignoredChannels.length ? u.settings.ignoredChannels.map(id => `<#${id}>`).join(', ') : 'None';
            const embed = new EmbedBuilder().setTitle('Settings').addFields({ name: 'Snooze', value: snoozed ? 'Active' : 'No' }, { name: 'Ignored Channels', value: channels }).setColor(0x5865F2);
            await i.reply({ embeds: [embed], ephemeral: true });
        }
    }
});

client.on(Events.MessageCreate, async message => {
    if (message.author.bot || !message.guild) return;

    const authorId = message.author.id;
    const channelId = message.channel.id;
    const channelName = (message.channel as any).name?.toLowerCase() || '';

    recentMessages.set(authorId, { channelId, timestamp: Date.now() });

    for (const [trackedUserId, data] of Object.entries(userData.users)) {
        if (trackedUserId === authorId) continue;

        // 1. Permission Check
        const guildMember = await message.guild.members.fetch(trackedUserId).catch(() => null);
        if (!guildMember) continue;
        const perms = (message.channel as TextChannel).permissionsFor(guildMember);
        if (!perms || !perms.has(PermissionsBitField.Flags.ViewChannel)) continue;

        // 2. Settings
        if (data.settings.snoozeUntil && data.settings.snoozeUntil > Date.now()) continue;
        if (data.settings.ignoredUsers.includes(authorId)) continue;
        if (data.settings.ignoredChannels.includes(channelId)) continue;

        // 3. Safety names
        if (['staff', 'mod', 'admin', 'log'].some(s => channelName.includes(s))) continue;

        // 4. Activity Check
        const lastMsg = recentMessages.get(trackedUserId);
        const lastType = recentTypers.get(trackedUserId);
        const active = (lastMsg && lastMsg.channelId === channelId && Date.now() - lastMsg.timestamp < 60000) ||
                       (lastType && lastType.channelId === channelId && Date.now() - lastType.timestamp < 60000);
        if (active) continue;

        const triggerKw = data.keywords.find(k => {
            if (k.channelId && k.channelId !== channelId) return false;
            if (k.cooldown && k.lastTriggered && (Date.now() - k.lastTriggered < k.cooldown * 60000)) return false;
            return getMatchRegex(k.keyword, k.mode).test(message.content);
        });

        if (!triggerKw) continue;

        if (triggerKw.aiContext) {
            const isRelevant = await checkAIRelevance(message.content, triggerKw.aiContext);
            if (!isRelevant) continue;
        }

        // Notify
        triggerKw.lastTriggered = Date.now();
        if (!data.stats[triggerKw.keyword]) data.stats[triggerKw.keyword] = { triggers: 0, lastTriggered: 0 };
        data.stats[triggerKw.keyword].triggers++;
        data.stats[triggerKw.keyword].lastTriggered = Date.now();
        saveData();

        try {
            const userObj = await client.users.fetch(trackedUserId);
            const messageLink = `https://discord.com/channels/${message.guild.id}/${message.channel.id}/${message.id}`;
            const embed = new EmbedBuilder()
                .setColor(0x5865F2)
                .setAuthor({ name: `In ${message.guild.name} • #${(message.channel as any).name}` })
                .setDescription(`Highlight: **${triggerKw.keyword}**`)
                .addFields({ name: message.author.tag, value: message.content.substring(0, 1024) })
                .addFields({ name: 'Source message', value: `[Jump to message](${messageLink})` })
                .setTimestamp();
            await userObj.send({ embeds: [embed] });
        } catch (e) {}
    }
});

client.login(process.env.TOKEN);
