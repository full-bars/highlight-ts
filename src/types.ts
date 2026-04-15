export interface Keyword {
    keyword: string;
    channelId: string | null;
    aiContext?: string;
    mode: 'strict' | 'loose' | 'exact';
    cooldown: number;
    lastTriggered: number;
}

export interface UserSettings {
    snoozeUntil: number | null;
    ignoredUsers: string[];
    ignoredChannels: string[];
}

export interface UserProfile {
    keywords: Keyword[];
    settings: UserSettings;
    stats: Record<string, { triggers: number; lastTriggered: number }>;
}

export interface UserData {
    users: Record<string, UserProfile>;
    stats: Record<string, any>;
}
