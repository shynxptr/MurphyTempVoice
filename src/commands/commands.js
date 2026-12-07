import {
  ChannelType,
  EmbedBuilder,
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandBuilder,
} from 'discord.js';
import { config } from '../config.js';
import {
  getGuildConfig,
  getGuildHubByJoinChannel,
  getGuildHubs,
  getTempChannel,
  removeGuildHub,
  setGuildConfig,
  upsertGuildHub,
} from '../store.js';
import { buildInterfacePayload } from '../ui/interfaceBuilder.js';
import {
  blockUsers,
  claimChannel,
  deleteOwnerChannel,
  inviteUsers,
  kickMembers,
  renameVoiceChannel,
  setPrivacyMode,
  setVoiceLimit,
  togglePrivateChat,
  toggleWaitingRoom,
  transferOwnership,
  trustUsers,
  unblockUsers,
  untrustUsers,
} from '../services/voiceActions.js';
import {
  getEffectiveAllowAnyBot,
  getEffectiveStayBotIds,
} from '../services/voiceManager.js';

export const commandBuilders = [
  new SlashCommandBuilder()
    .setName('setup')
    .setDescription('Configure Murphy Temp Voice hubs (supports multiple categories)')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addSubcommand((sub) =>
      sub
        .setName('add')
        .setDescription('Add or update a Join-to-Create hub and its target category')
        .addChannelOption((opt) =>
          opt
            .setName('category')
            .setDescription('Target category where created voice channels will be placed (optional)')
            .addChannelTypes(ChannelType.GuildCategory)
        )
        .addChannelOption((opt) =>
          opt
            .setName('join_channel')
            .setDescription('Existing Join-to-Create voice channel (optional)')
            .addChannelTypes(ChannelType.GuildVoice)
        )
        .addChannelOption((opt) =>
          opt
            .setName('interface_channel')
            .setDescription('Existing text channel for the interface panel (optional)')
            .addChannelTypes(ChannelType.GuildText)
        )
        .addBooleanOption((opt) =>
          opt
            .setName('create_interface')
            .setDescription('Create/send a 15-button interface panel for this hub (default: true)')
        )
        .addStringOption((opt) =>
          opt
            .setName('name_template')
            .setDescription("Default channel name template, e.g. {username}'s VC")
            .setMaxLength(80)
        )
    )
    .addSubcommand((sub) =>
      sub
        .setName('set-category')
        .setDescription('Set which category a Join-to-Create channel creates voice channels in')
        .addChannelOption((opt) =>
          opt
            .setName('join_channel')
            .setDescription('Configured Join-to-Create voice channel')
            .addChannelTypes(ChannelType.GuildVoice)
            .setRequired(true)
        )
        .addChannelOption((opt) =>
          opt
            .setName('category')
            .setDescription('Target category where created voice channels will be placed')
            .addChannelTypes(ChannelType.GuildCategory)
            .setRequired(true)
        )
    )
    .addSubcommand((sub) =>
      sub.setName('list').setDescription('List all configured TempVoice hubs and target categories')
    )
    .addSubcommand((sub) =>
      sub
        .setName('remove')
        .setDescription('Remove a Join-to-Create hub from Murphy Temp Voice config')
        .addChannelOption((opt) =>
          opt
            .setName('join_channel')
            .setDescription('Join-to-Create voice channel to remove')
            .addChannelTypes(ChannelType.GuildVoice)
        )
        .addStringOption((opt) =>
          opt
            .setName('channel_id')
            .setDescription('Channel ID if the Join-to-Create channel was already deleted')
            .setMaxLength(32)
        )
    ),

  new SlashCommandBuilder()
    .setName('afk-bots')
    .setDescription('Manage whitelisted AFK/Music bots that keep TempVoice channels alive')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addSubcommand((sub) =>
      sub
        .setName('add')
        .setDescription('Add a bot to the TempVoice keep-alive whitelist')
        .addUserOption((opt) =>
          opt.setName('bot').setDescription('The AFK/Music bot user').setRequired(true)
        )
    )
    .addSubcommand((sub) =>
      sub
        .setName('remove')
        .setDescription('Remove a bot from this server whitelist')
        .addUserOption((opt) =>
          opt.setName('bot').setDescription('The bot to remove').setRequired(true)
        )
    )
    .addSubcommand((sub) =>
      sub.setName('list').setDescription('List all whitelisted AFK/Music bots')
    )
    .addSubcommand((sub) =>
      sub
        .setName('any-bot')
        .setDescription('Allow or disallow ANY bot from keeping TempVoice channels alive')
        .addBooleanOption((opt) =>
          opt.setName('enabled').setDescription('True = any bot keeps room alive').setRequired(true)
        )
    ),

  new SlashCommandBuilder()
    .setName('voice')
    .setDescription('Manage your active Murphy Temp Voice channel')
    .addSubcommand((sub) =>
      sub
        .setName('name')
        .setDescription('Rename your voice channel')
        .addStringOption((opt) =>
          opt.setName('name').setDescription('New channel name').setRequired(true).setMaxLength(100)
        )
    )
    .addSubcommand((sub) =>
      sub
        .setName('limit')
        .setDescription('Set user limit (0 = unlimited, max 99)')
        .addIntegerOption((opt) =>
          opt.setName('count').setDescription('User limit').setRequired(true).setMinValue(0).setMaxValue(99)
        )
    )
    .addSubcommand((sub) => sub.setName('lock').setDescription('Lock your voice channel'))
    .addSubcommand((sub) => sub.setName('unlock').setDescription('Unlock your voice channel'))
    .addSubcommand((sub) => sub.setName('ghost').setDescription('Hide your voice channel'))
    .addSubcommand((sub) => sub.setName('unghost').setDescription('Make your voice channel visible'))
    .addSubcommand((sub) => sub.setName('waiting-room').setDescription('Toggle waiting room'))
    .addSubcommand((sub) => sub.setName('chat').setDescription('Toggle private text chat'))
    .addSubcommand((sub) =>
      sub
        .setName('trust')
        .setDescription('Trust a user in your voice channel')
        .addUserOption((opt) => opt.setName('user').setDescription('User to trust').setRequired(true))
    )
    .addSubcommand((sub) =>
      sub
        .setName('untrust')
        .setDescription('Remove trust from a user')
        .addUserOption((opt) => opt.setName('user').setDescription('User to untrust').setRequired(true))
    )
    .addSubcommand((sub) =>
      sub
        .setName('invite')
        .setDescription('Invite a user to your voice channel via DM')
        .addUserOption((opt) => opt.setName('user').setDescription('User to invite').setRequired(true))
    )
    .addSubcommand((sub) =>
      sub
        .setName('kick')
        .setDescription('Kick a member from your voice channel')
        .addUserOption((opt) => opt.setName('user').setDescription('User to kick').setRequired(true))
    )
    .addSubcommand((sub) =>
      sub
        .setName('block')
        .setDescription('Block a user from your voice channel')
        .addUserOption((opt) => opt.setName('user').setDescription('User to block').setRequired(true))
    )
    .addSubcommand((sub) =>
      sub
        .setName('unblock')
        .setDescription('Unblock a user from your voice channel')
        .addUserOption((opt) => opt.setName('user').setDescription('User to unblock').setRequired(true))
    )
    .addSubcommand((sub) => sub.setName('claim').setDescription('Claim ownership if owner left'))
    .addSubcommand((sub) =>
      sub
        .setName('transfer')
        .setDescription('Transfer ownership to another member in the channel')
        .addUserOption((opt) => opt.setName('user').setDescription('New owner').setRequired(true))
    )
    .addSubcommand((sub) => sub.setName('delete').setDescription('Delete your voice channel'))
    .addSubcommand((sub) => sub.setName('info').setDescription('Show status of your voice channel')),
];

function collectSetupPermWarnings(guild, joinCh, category) {
  const requiredPerms = [
    ['ViewChannel', PermissionFlagsBits.ViewChannel],
    ['Connect', PermissionFlagsBits.Connect],
    ['ManageChannels', PermissionFlagsBits.ManageChannels],
    ['MoveMembers', PermissionFlagsBits.MoveMembers],
  ];
  const me = guild.members.me;
  const warnings = [];

  if (joinCh) {
    const joinPerms = joinCh.permissionsFor(me);
    const missingJoin = requiredPerms
      .filter(([, flag]) => !joinPerms?.has(flag))
      .map(([label]) => label);
    if (missingJoin.length) {
      warnings.push(`⚠️ Bot missing permissions in <#${joinCh.id}>: **${missingJoin.join(', ')}**`);
    }
  }

  if (category) {
    const catPerms = category.permissionsFor(me);
    const missingCat = requiredPerms
      .filter(([, flag]) => !catPerms?.has(flag))
      .map(([label]) => label);
    if (missingCat.length) {
      warnings.push(`⚠️ Bot missing permissions in category <#${category.id}>: **${missingCat.join(', ')}**`);
    }
  }

  return warnings;
}

async function handleSetup(interaction) {
  const guild = interaction.guild;
  const sub = interaction.options.getSubcommand();

  if (sub === 'list') {
    const hubs = getGuildHubs(guild.id);
    if (!hubs.length) {
      return interaction.reply({
        content: 'No TempVoice hubs configured yet. Run `/setup add` to create one.',
        flags: MessageFlags.Ephemeral,
      });
    }

    const lines = hubs.map((h, i) => {
      const cat = h.categoryId ? `<#${h.categoryId}>` : '_Same as Join channel_';
      const iface = h.interfaceChannelId ? `<#${h.interfaceChannelId}>` : '_Shared / None_';
      return (
        `**${i + 1}.** Join: <#${h.joinToCreateChannelId}> (\`${h.joinToCreateChannelId}\`)\n` +
        `   • Target Category: ${cat}\n` +
        `   • Name Template: \`${h.defaultNameTemplate}\`\n` +
        `   • Interface: ${iface}`
      );
    });

    return interaction.reply({
      content: `**Murphy Temp Voice — Configured Hubs (${hubs.length})**\n\n${lines.join('\n\n')}`,
      flags: MessageFlags.Ephemeral,
    });
  }

  if (sub === 'remove') {
    const joinCh = interaction.options.getChannel('join_channel');
    const rawId = interaction.options.getString('channel_id')?.trim();
    const targetId = joinCh?.id || rawId;

    if (!targetId) {
      return interaction.reply({
        content: 'Please specify either `join_channel` or `channel_id`.',
        flags: MessageFlags.Ephemeral,
      });
    }

    const removed = await removeGuildHub(guild.id, targetId);
    return interaction.reply({
      content: removed
        ? `🗑️ Removed Join-to-Create hub (\`${targetId}\`) from Murphy Temp Voice config.`
        : `⚠️ No configured hub found for channel ID \`${targetId}\`.`,
      flags: MessageFlags.Ephemeral,
    });
  }

  if (sub === 'set-category') {
    const joinCh = interaction.options.getChannel('join_channel', true);
    const category = interaction.options.getChannel('category', true);
    const existing = getGuildHubByJoinChannel(guild.id, joinCh.id);

    if (!existing) {
      return interaction.reply({
        content:
          `⚠️ <#${joinCh.id}> is not configured as a Join-to-Create hub yet.\n` +
          `Use \`/setup add join_channel:<#${joinCh.id}> category:${category.name}\` first.`,
        flags: MessageFlags.Ephemeral,
      });
    }

    await upsertGuildHub(guild.id, { ...existing, categoryId: category.id });
    const permWarnings = collectSetupPermWarnings(guild, joinCh, category);

    return interaction.reply({
      content:
        `✅ Updated target category for <#${joinCh.id}>!\n` +
        `• New voice channels created from <#${joinCh.id}> will now be placed in **${category.name}** (<#${category.id}>).` +
        (permWarnings.length ? `\n\n${permWarnings.join('\n')}` : ''),
      flags: MessageFlags.Ephemeral,
    });
  }

  // sub === 'add'
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  let category = interaction.options.getChannel('category');
  let interfaceCh = interaction.options.getChannel('interface_channel');
  let joinCh = interaction.options.getChannel('join_channel');
  const createInterface = interaction.options.getBoolean('create_interface') ?? true;
  const existingHub = joinCh ? getGuildHubByJoinChannel(guild.id, joinCh.id) : null;
  const nameTemplate =
    interaction.options.getString('name_template') ||
    existingHub?.defaultNameTemplate ||
    "{username}'s VC";

  if (!category && existingHub?.categoryId) {
    category = await guild.channels.fetch(existingHub.categoryId).catch(() => null);
  }
  if (!category && joinCh?.parentId) {
    category = await guild.channels.fetch(joinCh.parentId).catch(() => null);
  }
  if (!category) {
    category = await guild.channels.create({
      name: 'Murphy Temp Voice',
      type: ChannelType.GuildCategory,
    });
  }

  let sentMessage = null;
  if (!interfaceCh && createInterface) {
    interfaceCh = await guild.channels.create({
      name: 'interface',
      type: ChannelType.GuildText,
      parent: category.id,
      permissionOverwrites: [
        {
          id: guild.roles.everyone.id,
          deny: [PermissionFlagsBits.SendMessages],
          allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.ReadMessageHistory],
        },
        {
          id: guild.members.me.id,
          allow: [
            PermissionFlagsBits.ViewChannel,
            PermissionFlagsBits.SendMessages,
            PermissionFlagsBits.EmbedLinks,
            PermissionFlagsBits.AttachFiles,
          ],
        },
      ],
    });
  }

  if (interfaceCh) {
    const payload = buildInterfacePayload(guild);
    sentMessage = await interfaceCh.send(payload);
  }

  if (!joinCh) {
    joinCh = await guild.channels.create({
      name: '➕ Join to Create',
      type: ChannelType.GuildVoice,
      parent: category.id,
      permissionOverwrites: [
        {
          id: guild.members.me.id,
          allow: [
            PermissionFlagsBits.ViewChannel,
            PermissionFlagsBits.Connect,
            PermissionFlagsBits.ManageChannels,
            PermissionFlagsBits.MoveMembers,
          ],
        },
      ],
    });
  }

  const permWarnings = collectSetupPermWarnings(guild, joinCh, category);

  await upsertGuildHub(guild.id, {
    joinToCreateChannelId: joinCh.id,
    categoryId: category.id,
    interfaceChannelId: interfaceCh?.id ?? existingHub?.interfaceChannelId ?? null,
    interfaceMessageId: sentMessage?.id ?? existingHub?.interfaceMessageId ?? null,
    defaultNameTemplate: nameTemplate,
  });

  const totalHubs = getGuildHubs(guild.id).length;

  await interaction.editReply(
    `✅ **Murphy Temp Voice** hub ${existingHub ? 'updated' : 'added'}! (Total hubs in server: **${totalHubs}**)\n` +
      `• Join to Create: <#${joinCh.id}>\n` +
      `• Target Category (created VCs): <#${category.id}>\n` +
      `• Name Template: \`${nameTemplate}\`\n` +
      `• Interface: ${interfaceCh ? `<#${interfaceCh.id}>` : '_None (using existing shared interface)_'}\n` +
      `• Grace period when empty: **${config.emptyGraceSeconds}s**\n\n` +
      (permWarnings.length ? `${permWarnings.join('\n')}\n\n` : '') +
      `Use \`/setup set-category\` anytime to change which category a Join-to-Create places voice channels into.`
  );
}

async function handleAfkBots(interaction) {
  const guild = interaction.guild;
  const sub = interaction.options.getSubcommand();
  const guildCfg = getGuildConfig(guild.id) ?? {};
  const list = new Set(guildCfg.stayBotIds ?? []);

  if (sub === 'add') {
    const user = interaction.options.getUser('bot', true);
    if (!user.bot) {
      return interaction.reply({
        content: `⚠️ <@${user.id}> is not a bot account. Only bot accounts should be added to the AFK whitelist.`,
        flags: MessageFlags.Ephemeral,
      });
    }
    list.add(user.id);
    await setGuildConfig(guild.id, { stayBotIds: [...list] });
    return interaction.reply({
      content: `✅ Added <@${user.id}> (\`${user.id}\`) to the AFK/Music bot keep-alive whitelist.`,
      flags: MessageFlags.Ephemeral,
    });
  }

  if (sub === 'remove') {
    const user = interaction.options.getUser('bot', true);
    list.delete(user.id);
    await setGuildConfig(guild.id, { stayBotIds: [...list] });
    return interaction.reply({
      content: `🗑️ Removed <@${user.id}> from this server's AFK whitelist.`,
      flags: MessageFlags.Ephemeral,
    });
  }

  if (sub === 'any-bot') {
    const enabled = interaction.options.getBoolean('enabled', true);
    await setGuildConfig(guild.id, { allowAnyBotStay: enabled });
    return interaction.reply({
      content: enabled
        ? '✅ **Any bot** connected to a TempVoice channel will now keep it alive.'
        : '🔒 Only **whitelisted AFK/Music bots** will keep TempVoice channels alive.',
      flags: MessageFlags.Ephemeral,
    });
  }

  if (sub === 'list') {
    const effective = [...getEffectiveStayBotIds(guildCfg)];
    const anyBot = getEffectiveAllowAnyBot(guildCfg);
    const formatted = effective.length
      ? effective.map((id) => `• <@${id}> (\`${id}\`)`).join('\n')
      : '_None configured yet._';

    return interaction.reply({
      content:
        `**Murphy Temp Voice — AFK Keep-Alive Bots**\n` +
        `• Allow any bot: **${anyBot ? 'Yes' : 'No (Whitelist only)'}**\n` +
        `• Empty grace period: **${config.emptyGraceSeconds}s**\n` +
        `• Whitelisted bots:\n${formatted}`,
      flags: MessageFlags.Ephemeral,
    });
  }
}

async function handleVoiceCommand(interaction) {
  const sub = interaction.options.getSubcommand();
  const member = interaction.member;
  const voiceChannel = member?.voice?.channel;

  if (!voiceChannel) {
    return interaction.reply({
      content: 'You must be connected to a voice channel first.',
      flags: MessageFlags.Ephemeral,
    });
  }

  const record = getTempChannel(voiceChannel.id);
  if (!record) {
    return interaction.reply({
      content: 'This voice channel is not a **Murphy Temp Voice** channel.',
      flags: MessageFlags.Ephemeral,
    });
  }

  if (sub === 'info') {
    const guildCfg = getGuildConfig(interaction.guild.id);
    const stayBotIds = getEffectiveStayBotIds(guildCfg);
    const anyBot = getEffectiveAllowAnyBot(guildCfg);
    const activeAfkBots = [...voiceChannel.members.values()].filter(
      (m) => m.user.bot && (anyBot || stayBotIds.has(m.id))
    );

    const embed = new EmbedBuilder()
      .setColor(0x2b2d31)
      .setTitle(`🎙️ ${voiceChannel.name}`)
      .addFields(
        { name: 'Owner', value: `<@${record.ownerId}>`, inline: true },
        {
          name: 'Limit',
          value: voiceChannel.userLimit ? `${voiceChannel.userLimit}` : 'Unlimited',
          inline: true,
        },
        {
          name: 'Privacy',
          value: record.hidden ? 'Invisible' : record.locked ? 'Locked' : 'Unlocked',
          inline: true,
        },
        {
          name: 'AFK Guard Bot',
          value: activeAfkBots.length
            ? activeAfkBots.map((b) => `<@${b.id}>`).join(', ')
            : 'None in room',
          inline: false,
        }
      );

    return interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
  }

  if (sub === 'claim') {
    const res = await claimChannel(interaction.guild, record, voiceChannel, member);
    return interaction.reply({ content: res.message, flags: MessageFlags.Ephemeral });
  }

  if (record.ownerId !== interaction.user.id) {
    return interaction.reply({
      content: `Only the room owner (<@${record.ownerId}>) can use this command.`,
      flags: MessageFlags.Ephemeral,
    });
  }

  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  let res;
  switch (sub) {
    case 'name':
      res = await renameVoiceChannel(voiceChannel, interaction.options.getString('name', true));
      break;
    case 'limit':
      res = await setVoiceLimit(voiceChannel, interaction.options.getInteger('count', true));
      break;
    case 'lock':
      res = await setPrivacyMode(interaction.guild, record, voiceChannel, 'lock');
      break;
    case 'unlock':
      res = await setPrivacyMode(interaction.guild, record, voiceChannel, 'unlock');
      break;
    case 'ghost':
      res = await setPrivacyMode(interaction.guild, record, voiceChannel, 'invisible');
      break;
    case 'unghost':
      res = await setPrivacyMode(interaction.guild, record, voiceChannel, 'visible');
      break;
    case 'waiting-room':
      res = await toggleWaitingRoom(interaction.guild, record, voiceChannel);
      break;
    case 'chat':
      res = await togglePrivateChat(interaction.guild, record, voiceChannel);
      break;
    case 'trust':
      res = await trustUsers(interaction.guild, record, voiceChannel, [
        interaction.options.getUser('user', true).id,
      ]);
      break;
    case 'untrust':
      res = await untrustUsers(interaction.guild, record, voiceChannel, [
        interaction.options.getUser('user', true).id,
      ]);
      break;
    case 'invite':
      res = await inviteUsers(voiceChannel, member, [
        interaction.options.getUser('user', true).id,
      ]);
      break;
    case 'kick':
      res = await kickMembers(record, voiceChannel, [
        interaction.options.getUser('user', true).id,
      ]);
      break;
    case 'block':
      res = await blockUsers(interaction.guild, record, voiceChannel, [
        interaction.options.getUser('user', true).id,
      ]);
      break;
    case 'unblock':
      res = await unblockUsers(interaction.guild, record, voiceChannel, [
        interaction.options.getUser('user', true).id,
      ]);
      break;
    case 'transfer':
      res = await transferOwnership(
        interaction.guild,
        record,
        voiceChannel,
        interaction.options.getUser('user', true).id
      );
      break;
    case 'delete':
      res = await deleteOwnerChannel(interaction.guild, record);
      break;
    default:
      res = { ok: false, message: 'Unknown subcommand.' };
  }

  return interaction.editReply(res.message);
}

export async function handleSlashCommand(interaction) {
  try {
    if (interaction.commandName === 'setup') return await handleSetup(interaction);
    if (interaction.commandName === 'afk-bots') return await handleAfkBots(interaction);
    if (interaction.commandName === 'voice') return await handleVoiceCommand(interaction);
  } catch (err) {
    console.error('[SlashCommand] Error:', err);
    const payload = { content: `Error: ${err.message}`, flags: MessageFlags.Ephemeral };
    if (interaction.deferred || interaction.replied) {
      await interaction.editReply(payload).catch(() => {});
    } else {
      await interaction.reply(payload).catch(() => {});
    }
  }
}

