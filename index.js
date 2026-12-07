// Food Delivery Ticket Bot v2 (discord.js v14)
// ENV: TOKEN (required) — put it in the .env file next to this file
require('dotenv').config();
const fs = require('node:fs');
const path = require('node:path');
const {
  Client, GatewayIntentBits, PermissionFlagsBits, ChannelType, EmbedBuilder,
  ActionRowBuilder, ButtonBuilder, ButtonStyle, StringSelectMenuBuilder,
  ModalBuilder, TextInputBuilder, TextInputStyle, AttachmentBuilder,
  SlashCommandBuilder, Events, AuditLogEvent, MessageFlags,
} = require('discord.js');

// ======== CONFIG (edit these) ========
const CHEF_ROLE_ID = '1578547260072009894';
const CLAIM_AUDIT_CHANNEL_ID = '1578547261015851049';
const MAX_ACTIVE_CLAIMS_PER_CHEF = 3;
const FAST_CLAIM_THRESHOLD_MS = 500; // in milliseconds: claims faster than this after the customer's photo is received get flagged
const ADMIN_ROLE_ID = '1578547260097171641';
const MENU_CHANNEL_ID = '1578547260810072208';
const TRANSCRIPT_CHANNEL_ID = '1578547261225443482';
const DISCOUNT_CHANNEL_ID = '1563021883790725120';
const FEE_ANNOUNCEMENT_CHANNEL_ID = '1578547261225443480';
const FEE_DESTINATION_CHANNEL_ID = '1569455590349209793';
const DUE_ROLE_ID = '1578547260097171639';           // the fee role
const FEE_CONFIRM_ROLE_ID = '1578549836511449311';  // people with this role get DMed to confirm payments
const STATUS_CHANNEL_ID = '1578547260609007622';   // paste your store-status channel ID here (blank = the channel where you type /active or /inactive)
const LOGO_URL = '';            // paste a direct image link to your logo (blank = your server icon)
const ALERT_ROLE_NAME = 'Status Alerts';
const CAT_UNCLAIMED = 'Unclaimed';
const CAT_CLAIMED = 'Claimed';
const CAT_COMPLETED = 'Completed';
const COLOR = 0xff7a00;
// Discount rate per ordering option. These are always applied to every ticket.
const DIRECT_DISCOUNT_PERCENT = 60; // Direct orders
const UE_DISCOUNT_PERCENT = 50;     // UE (Uber Eats) orders
const ALT_ACCOUNT_AGE_DAYS = 7; // invited accounts newer than this count as alts / new accounts (not real invites)
// Required for the customer-photo gate. Also enable Message Content Intent in the Discord Developer Portal.
const CONTENT_INTENT = true;

// Customer loyalty rewards
const TEN_ORDER_ROLE_ID = '1578547260072009892';
const TWENTY_FIVE_ORDER_ROLE_ID = '1578547260072009893';
const REWARD_CHANNEL_ID = '1578547260609007621'; // where /sendrewardemblem posts
const INACTIVE_REMIND_MS = 15 * 60 * 1000; // quiet this long -> ping again
const INACTIVE_CLOSE_MS = 5 * 60 * 1000;   // still no reply this long after the ping -> close
const TIMEZONE = 'America/Chicago'; // decides what "today" means for /confirmtoday

// Payment networks shown in the dropdown. Paste your wallet address into each one.
// Any network whose address is left blank ('') is hidden. SOL and USDC intentionally share one Solana wallet.
const NETWORKS = [
  { key: 'btc',  label: 'Bitcoin (BTC)',   network: 'Bitcoin',                address: 'bc1qhmmx765pycjh4a5s7nu7zrgvy46202dhmyy8hx' },
  { key: 'eth',  label: 'Ethereum (ETH)',  network: 'Ethereum (ERC-20)',      address: '0x1F65a13B3FC886b542BB212cB4C6b87F7DD8dA7E' },
  { key: 'ltc',  label: 'Litecoin (LTC)',  network: 'Litecoin',               address: 'LU1dzzUe9z3aYtd7S146YQv6eCPQA1VHKV' },
  { key: 'sol',  label: 'Solana (SOL)',    network: 'Solana',                 address: 'GMcT1zo7dD2NF1zVLqPeB8QdmX8QJ4KHhNx78vfBp33U' },
  { key: 'usdc', label: 'USDC (Solana)',   network: 'Solana (SPL token)',     address: 'GMcT1zo7dD2NF1zVLqPeB8QdmX8QJ4KHhNx78vfBp33U' },
];

// Direct-order restaurants. pickupOnly items are hidden for Delivery.
const MENU = [
  { cat: 'Pizza', emoji: '🍕', items: [{ n: 'Domino’s' }, { n: 'Papa John’s' }, { n: 'Hungry Howie’s' }, { n: 'Little Caesars' }] },
  { cat: 'Burgers', emoji: '🍔', items: [{ n: 'Five Guys' }, { n: 'Steak ’n Shake' }, { n: 'Freddy’s' }, { n: 'Red Robin' }] },
  { cat: 'Chicken', emoji: '🍗', items: [{ n: 'Buffalo Wild Wings' }, { n: 'Church’s' }, { n: 'Raising Cane’s', pickupOnly: true }, { n: 'Bojangles' }] },
  { cat: 'Sandwiches', emoji: '🥪', items: [{ n: 'Jersey Mike’s' }, { n: 'Charleys' }, { n: 'Subway' }] },
  { cat: 'Tacos / Southwest', emoji: '🌮', items: [{ n: 'Del Taco' }, { n: 'Moe’s Southwest Grill' }] },
  { cat: 'Breakfast', emoji: '🍳', items: [{ n: 'Bob Evans' }] },
  { cat: 'Bowls', emoji: '🥗', items: [{ n: 'Panda Express' }, { n: 'Playa Bowls' }, { n: 'CAVA' }, { n: 'Qdoba' }] },
  { cat: 'Drinks', emoji: '🥤', items: [{ n: 'Tropical Smoothie' }, { n: 'Smoothie King' }, { n: 'Jamba' }] },
  { cat: 'Desserts', emoji: '🍰', items: [{ n: 'Dairy Queen' }, { n: 'Insomnia Cookies' }, { n: 'Auntie Anne’s' }, { n: 'Cinnabon' }] },
  { cat: 'Dining', emoji: '🍽️', items: [{ n: 'Applebee’s' }, { n: 'Olive Garden' }, { n: 'Panera' }, { n: 'Cheesecake Factory' }, { n: 'Ruby Tuesday' }, { n: 'P.F. Chang’s' }, { n: 'Sonic' }] },
];
// Active discounts are saved so they survive bot restarts.
const DISCOUNT_STATE_FILE = path.join(__dirname, 'discount-state.json');
let activeDiscounts = {};
try {
  if (fs.existsSync(DISCOUNT_STATE_FILE)) {
    activeDiscounts = JSON.parse(fs.readFileSync(DISCOUNT_STATE_FILE, 'utf8')) || {};
  }
} catch (error) {
  console.error('Could not load discount state:', error);
  activeDiscounts = {};
}

function saveDiscountState() {
  fs.writeFileSync(DISCOUNT_STATE_FILE, JSON.stringify(activeDiscounts, null, 2));
}

// Automated chef earnings, weekly fee records, and crypto fee payments (see NETWORKS + /feepanel).
const FEE_STATE_FILE = path.join(__dirname, 'fee-state.json');
let feeState = { fees: {}, earnings: {}, completedTickets: {}, pendingConfirms: {}, inactivity: {}, photo: {}, photoReceivedAt: {}, clientHistory: {}, historyCountedTickets: {}, rewardDms: {} };
try {
  if (fs.existsSync(FEE_STATE_FILE)) feeState = { ...feeState, ...JSON.parse(fs.readFileSync(FEE_STATE_FILE, 'utf8')) };
  feeState.earnings ||= {}; feeState.completedTickets ||= {}; feeState.fees ||= {}; feeState.pendingConfirms ||= {}; feeState.inactivity ||= {}; feeState.photo ||= {}; feeState.photoReceivedAt ||= {};
  feeState.clientHistory ||= {}; feeState.historyCountedTickets ||= {}; feeState.rewardDms ||= {};
} catch (error) { console.error('Could not load fee state:', error); }
function saveFeeState() { fs.writeFileSync(FEE_STATE_FILE, JSON.stringify(feeState, null, 2)); }

function spoiler(value) {
  const safe = String(value ?? 'Not provided').replace(/\|\|/g, '| |');
  return `||${safe}||`;
}

function rewardDmText(count) {
  const rewards = [];
  if (count >= 10) rewards.push('**10 completed orders:** 1 free order');
  if (count >= 25) rewards.push('**25 completed orders:** 3 free orders');
  return `🎉 **You unlocked a customer reward!**\n\n${rewards.join('\n')}\n\nPlease make a ticket to claim your prize. Our team will help you there.`;
}

async function syncCustomerRewards(guild, userId) {
  const count = Number(feeState.clientHistory[userId] || 0);
  const member = await guild.members.fetch(userId).catch(() => null);
  if (!member) return;

  const milestones = [
    { at: 10, roleId: TEN_ORDER_ROLE_ID, key: '10' },
    { at: 25, roleId: TWENTY_FIVE_ORDER_ROLE_ID, key: '25' },
  ];
  let unlocked = false;
  for (const milestone of milestones) {
    if (count < milestone.at) continue;
    const role = guild.roles.cache.get(milestone.roleId) || await guild.roles.fetch(milestone.roleId).catch(() => null);
    if (role && !member.roles.cache.has(role.id)) {
      await member.roles.add(role, `${milestone.at} completed customer orders`).catch(console.error);
    }
    if (!feeState.rewardDms[userId]?.[milestone.key]) {
      feeState.rewardDms[userId] ||= {};
      feeState.rewardDms[userId][milestone.key] = true;
      unlocked = true;
    }
  }
  if (unlocked) {
    const sent = await member.send(rewardDmText(count)).then(() => true).catch(() => false);
    if (sent) saveFeeState();
    else {
      // Let the next startup retry if the member has DMs disabled.
      for (const milestone of milestones) {
        if (count >= milestone.at) delete feeState.rewardDms[userId]?.[milestone.key];
      }
      saveFeeState();
    }
  }
}

async function recordClientOrderHistory(channel) {
  if (feeState.historyCountedTickets[channel.id]) return false;
  const customerId = ownerOf(channel);
  if (!customerId) return false;
  feeState.clientHistory[customerId] = Number(feeState.clientHistory[customerId] || 0) + 1;
  feeState.historyCountedTickets[channel.id] = {
    customerId,
    completedAt: new Date().toISOString(),
  };
  saveFeeState();
  await syncCustomerRewards(channel.guild, customerId);
  return true;
}

async function notifyExistingRewardHolders(guild) {
  await guild.members.fetch().catch(() => {});
  for (const [userId, member] of guild.members.cache) {
    if (member.user.bot) continue;
    const count = Number(feeState.clientHistory[userId] || 0);
    const hasTen = member.roles.cache.has(TEN_ORDER_ROLE_ID);
    const hasTwentyFive = member.roles.cache.has(TWENTY_FIVE_ORDER_ROLE_ID);
    if (!hasTen && !hasTwentyFive) continue;
    feeState.rewardDms[userId] ||= {};
    const keys = [];
    if (hasTen && !feeState.rewardDms[userId]['10']) keys.push('10');
    if (hasTwentyFive && !feeState.rewardDms[userId]['25']) keys.push('25');
    if (!keys.length) continue;
    const text = count >= 25
      ? rewardDmText(25)
      : count >= 10
        ? rewardDmText(10)
        : '🎉 You already have a customer reward role! Please make a ticket to claim your prize. Our team will help you there.';
    const sent = await member.send(text).then(() => true).catch(() => false);
    if (sent) {
      for (const key of keys) feeState.rewardDms[userId][key] = true;
      saveFeeState();
    }
  }
}


// Invite tracker + giveaway state (kept in its own file).
const INVITE_STATE_FILE = path.join(__dirname, 'invite-state.json');
let inviteState = { joins: {}, giveaway: null };
try {
  if (fs.existsSync(INVITE_STATE_FILE)) inviteState = { ...inviteState, ...JSON.parse(fs.readFileSync(INVITE_STATE_FILE, 'utf8')) };
} catch (e) { console.error('Could not load invite-state.json:', e); }
function saveInviteState() { fs.writeFileSync(INVITE_STATE_FILE, JSON.stringify(inviteState, null, 2)); }
function feeFor(userId) { return feeState.fees[userId] || null; }
// Weekly chef fee: 5% of that week's completed customer-paid total, never less than $5.
// Chefs with zero orders still owe the $5 minimum (keeps inactive chefs out).
const FEE_PERCENT = 5;
const MIN_WEEKLY_FEE = 5;
function weeklyFee(earned) {
  const total = Math.max(0, Number(earned) || 0);
  return Math.max(MIN_WEEKLY_FEE, Math.round(total * (FEE_PERCENT / 100) * 100) / 100);
}
// Lifetime customer-paid totals and fees per chef, summed across every recorded week.
function lifetimeChefTotals() {
  const out = {};
  for (const weekTotals of Object.values(feeState.earnings || {})) {
    for (const [id, t] of Object.entries(weekTotals || {})) {
      const earned = Number(t) || 0;
      const weekFee = weeklyFee(earned);
      out[id] ||= { earned: 0, fee: 0 };
      out[id].earned = Math.round((out[id].earned + earned) * 100) / 100;
      out[id].fee = Math.round((out[id].fee + weekFee) * 100) / 100;
    }
  }
  return out;
}
function currentWeekKey(date = new Date()) {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const day = d.getUTCDay() || 7; d.setUTCDate(d.getUTCDate() - day + 1);
  return d.toISOString().slice(0, 10);
}
async function recordCompletedChefOrder(channel, chefId, date = new Date()) {
  if (feeState.completedTickets[channel.id]) return null;
  const isOrder = m => m.author.id === client.user.id && m.embeds[0]?.fields?.some(f => ['Order Total', 'Customer Pays'].includes(f.name));
  // The order embed is the first message in the ticket, so look there first. Long tickets push it out of the last 50.
  const first = await channel.messages.fetch({ limit: 10, after: '0' }).catch(() => null);
  let order = first?.find(isOrder);
  if (!order) order = (await channel.messages.fetch({ limit: 50 }).catch(() => null))?.find(isOrder);
  if (feeState.completedTickets[channel.id]) return null; // re-check after the awaits above
  const fields = order?.embeds[0]?.fields || [];
  // Customer Pays is the discounted final amount; otherwise use the original Order Total.
  const customerPays = fields.find(f => f.name === 'Customer Pays');
  const totalField = customerPays || fields.find(f => f.name === 'Order Total');
  const amount = parseOrderTotal(totalField?.value);
  if (amount == null) return null;
  const week = currentWeekKey(date);
  feeState.earnings[week] ||= {};
  feeState.earnings[week][chefId] = Math.round(((feeState.earnings[week][chefId] || 0) + amount) * 100) / 100;
  feeState.completedTickets[channel.id] = { chefId, amount, week, completedAt: date.toISOString() };
  saveFeeState();
  return amount;
}
const dayKey = d => new Intl.DateTimeFormat('en-CA', { timeZone: TIMEZONE }).format(d);
// Who claimed a ticket, read from the order embed at the top of the channel.
async function findClaimer(ticket) {
  const first = await ticket.messages.fetch({ limit: 10, after: '0' }).catch(() => null);
  const orderMsg = first?.find(m => m.author.id === client.user.id && m.embeds[0]?.fields?.some(f => f.name === 'Claimed By'));
  return (orderMsg && getClaimer(orderMsg)) || null;
}
// Ping the customer to confirm. Nothing counts toward the chef's stats until they press the button.
async function askCustomerToConfirm(channel, chefId, ownerId) {
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`confirm_order:${chefId}`).setLabel('Confirm Order Received').setEmoji('✅').setStyle(ButtonStyle.Success));
  const msg = await channel.send({
    content: `✅ <@${ownerId}> your order is complete! Please press the button below to confirm you received it.`,
    components: [row], allowedMentions: { users: [ownerId] },
  });
  feeState.pendingConfirms[channel.id] = { chefId, askedAt: new Date().toISOString(), messageId: msg.id };
  saveFeeState();
}
const weekFromOption = which => currentWeekKey(which === 'last' ? new Date(Date.now() - 7 * 86400000) : new Date());
function isFeeAdmin(member) { return member.permissions.has(PermissionFlagsBits.Administrator) || member.roles.cache.has(ADMIN_ROLE_ID); }

function getActiveDiscount(guildId) {
  return Number(activeDiscounts[guildId] || 0);
}

// Picks the rate for a ticket from its service text (e.g. '🏪 Direct' or '🟢 UE (Uber Eats)').
// Always on: Direct = DIRECT_DISCOUNT_PERCENT, UE = UE_DISCOUNT_PERCENT.
function discountForService(service) {
  return /\bUE\b|uber/i.test(String(service || '')) ? UE_DISCOUNT_PERCENT : DIRECT_DISCOUNT_PERCENT;
}

function parseOrderTotal(value) {
  if (value == null) return null;
  const cleaned = String(value).replace(/,/g, '').replace(/[^0-9.]/g, '');
  if (!cleaned || (cleaned.match(/\./g) || []).length > 1) return null;
  const amount = Number(cleaned);
  return Number.isFinite(amount) && amount >= 0 ? amount : null;
}

function money(amount) {
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(amount);
}

function discountFields(total, percent) {
  const savings = Math.round(total * (percent / 100) * 100) / 100;
  const finalTotal = Math.round((total - savings) * 100) / 100;
  return [
    { name: '💸 Discount', value: `**${percent}% OFF**`, inline: true },
    { name: 'Was', value: money(total), inline: true },
    { name: 'Save', value: money(savings), inline: true },
    { name: 'Customer Pays', value: `**${money(finalTotal)}**`, inline: true },
  ];
}

// Discount details are attached to the original order embed, not sent as a second message.
async function updateTicketDiscount(channel, total, percent) {
  const recent = await channel.messages.fetch({ limit: 50 }).catch(() => null);
  const orderMessage = recent?.find(message =>
    message.author.id === client.user.id &&
    message.embeds[0]?.title?.startsWith('🍽️ New ')
  );
  if (!orderMessage) return;

  const embed = EmbedBuilder.from(orderMessage.embeds[0]);
  const discountNames = new Set(['💸 Discount', 'Was', 'Save', 'Customer Pays']);
  const fields = (embed.data.fields || []).filter(field => !discountNames.has(field.name));
  if (percent > 0 && total != null) fields.push(...discountFields(total, percent));
  embed.setFields(fields);
  await orderMessage.edit({ embeds: [embed] });
}

async function updateOpenTicketsForDiscount(guild, percent) {
  await guild.channels.fetch();
  let updated = 0;
  let skipped = 0;

  for (const categoryName of [CAT_UNCLAIMED, CAT_CLAIMED]) {
    const category = getCat(guild, categoryName);
    if (!category) continue;

    const tickets = guild.channels.cache.filter(channel =>
      channel.type === ChannelType.GuildText && channel.parentId === category.id
    );

    for (const ticket of tickets.values()) {
      const messages = await ticket.messages.fetch({ limit: 50 }).catch(() => null);
      const orderMessage = messages?.find(message =>
        message.author.id === client.user.id &&
        message.embeds[0]?.fields?.some(field => field.name.toLowerCase() === 'order total')
      );
      const totalField = orderMessage?.embeds[0]?.fields?.find(
        field => field.name.toLowerCase() === 'order total'
      );
      const total = parseOrderTotal(totalField?.value);

      if (total == null) {
        skipped++;
        continue;
      }

      const serviceField = orderMessage?.embeds[0]?.fields?.find(field => field.name === 'Service');
      await updateTicketDiscount(ticket, total, discountForService(serviceField?.value));
      updated++;
    }
  }

  return { updated, skipped };
}

// =====================================

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMembers,
    GatewayIntentBits.GuildInvites,
    GatewayIntentBits.GuildMessages,
    // Needed to SEE photos customers send (and message text in transcripts). Only turned on when you add
    // MESSAGE_CONTENT_INTENT=true to .env, AFTER enabling "Message Content Intent" in the Dev Portal
    // (Bot tab > Privileged Gateway Intents > Save Changes). Otherwise the bot would fail to log in.
    ...(CONTENT_INTENT ? [GatewayIntentBits.MessageContent] : []),
  ],
});

// ---------- helpers ----------
const esc = (s = '') => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const getCat = (g, name) => g.channels.cache.find(c => c.type === ChannelType.GuildCategory && c.name === name);
const getChef = g => g.roles.cache.get(CHEF_ROLE_ID);
const ownerOf = ch => (ch.topic || '').match(/owner:(\d+)/)?.[1];
const methodLabel = m => (m === 'delivery' ? 'Delivery' : 'Pick Up');

function isStaff(member, guild) {
  const chef = getChef(guild);
  return member.permissions.has(PermissionFlagsBits.Administrator) || (chef && member.roles.cache.has(chef.id));
}
function getClaimer(msg) {
  const f = msg.embeds[0]?.fields?.find(x => x.name === 'Claimed By');
  return f?.value?.match(/\d+/)?.[0] || null;
}
function setClaimField(msg, userId) {
  const e = EmbedBuilder.from(msg.embeds[0]);
  const fields = (e.data.fields || []).filter(f => f.name !== 'Claimed By');
  fields.push({ name: 'Claimed By', value: userId ? `<@${userId}>` : 'Nobody yet', inline: true });
  e.setFields(fields);
  return e;
}
// Claimed ticket: only the claimer and ticket owner can view and type.
// The claimer's member-specific allow overrides the Chef-role deny.
// Discord server owners and members with the Administrator permission always bypass channel overwrites.
async function lockToClaimer(channel, claimerId) {
  const guild = channel.guild;
  const owner = ownerOf(channel);

  // Explicitly allow only the two ticket participants.
  await channel.permissionOverwrites.edit(claimerId, {
    ViewChannel: true, SendMessages: true, ReadMessageHistory: true, AttachFiles: true, EmbedLinks: true,
  });
  if (owner) await channel.permissionOverwrites.edit(owner, {
    ViewChannel: true, SendMessages: true, ReadMessageHistory: true, AttachFiles: true, EmbedLinks: true,
  });

  // Hide the claimed ticket from every other chef and from the configured admin role.
  // Member-specific allows above still let the assigned chef see their own ticket.
  await channel.permissionOverwrites.edit(CHEF_ROLE_ID, {
    ViewChannel: false, SendMessages: false, ReadMessageHistory: false,
  });
  if (guild.roles.cache.has(ADMIN_ROLE_ID)) {
    await channel.permissionOverwrites.edit(ADMIN_ROLE_ID, {
      ViewChannel: false, SendMessages: false, ReadMessageHistory: false,
    });
  }
}
// Back to unclaimed: chefs read-only, admin role can type again (same as a fresh ticket).
async function unlockFromClaimer(channel, claimerId) {
  const guild = channel.guild;
  await channel.permissionOverwrites.edit(CHEF_ROLE_ID, { ViewChannel: true, SendMessages: false, ReadMessageHistory: true });
  if (claimerId && claimerId !== ownerOf(channel)) await channel.permissionOverwrites.delete(claimerId).catch(() => {});
  if (guild.roles.cache.has(ADMIN_ROLE_ID)) {
    await channel.permissionOverwrites.edit(ADMIN_ROLE_ID, { ViewChannel: true, SendMessages: true, ReadMessageHistory: true });
  }
}
const textField = (id, label, max = 200) =>
  new ActionRowBuilder().addComponents(
    new TextInputBuilder().setCustomId(id).setLabel(label).setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(max));

// ---------- order panel ----------
function panelPayload(guildId) {
  const menuLink = `https://discord.com/channels/${guildId}/${MENU_CHANNEL_ID}`;
  const embed = new EmbedBuilder()
    .setColor(COLOR)
    .setTitle('🍔 Hungry? We\'ve got you covered.')
    .setDescription(`[Browse our menu](${menuLink}), find what you're craving, and open a ticket to place your order.`)
    .addFields({
      name: '📋 How to Order — Fast, Easy & Eat',
      value:
        `**1.** [Browse the menu](${menuLink}) and pick what you're craving.\n` +
        '**2.** Choose **Delivery** or **Pick Up** from the dropdown below.\n' +
        '**3.** Fill out your order details.\n' +
        '**4.** A chef will claim your ticket — then sit back and eat! 🍽️',
    })
    .addFields({
      name: '🏆 Customer Rewards',
      value: '🥉 **10 completed orders** → 1 free order\n🥇 **25 completed orders** → 3 free orders\nYour completed orders are saved in your customer history. Use `/history` to check your progress.',
    });

  const menu = new StringSelectMenuBuilder()
    .setCustomId('order_method')
    .setPlaceholder('How would you like to order?')
    .addOptions(
      { label: 'Delivery', value: 'delivery', description: 'We bring it to your door', emoji: '🚗' },
      { label: 'Pick Up', value: 'pickup', description: 'Come grab it yourself', emoji: '🛍️' },
    );
  return { embeds: [embed], components: [new ActionRowBuilder().addComponents(menu)] };
}

// ---------- store status ----------
function statusPayload(open, guild) {
  const embed = new EmbedBuilder()
    .setColor(open ? 0x2ecc71 : 0xe74c3c)
    .setTitle('Store Status')
    .setDescription(
      `${open ? '🟢' : '🔴'} **${open ? 'OPEN' : 'CLOSED'}**\n\n` +
      `${open ? 'Orders are currently being accepted.' : 'Orders are currently not being accepted.'}\n\n` +
      'Subscribe below to be notified when the status changes.')
    .setTimestamp();
  const logo = LOGO_URL || guild.iconURL({ size: 256 });
  if (logo) embed.setThumbnail(logo); // logo on the right side
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('status_alerts').setLabel('Get status alerts').setEmoji('🔔').setStyle(ButtonStyle.Primary));
  return { embeds: [embed], components: [row] };
}

async function getAlertRole(guild) {
  await guild.roles.fetch();
  let role = guild.roles.cache.find(r => r.name === ALERT_ROLE_NAME);
  if (!role) role = await guild.roles.create({ name: ALERT_ROLE_NAME, mentionable: true, reason: 'Store status alerts' });
  return role;
}

async function setStatus(interaction, open) {
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const guild = interaction.guild;
  if (!isStaff(interaction.member, guild)) return interaction.editReply('❌ Only chefs and admins can change the store status.');

  const channel = STATUS_CHANNEL_ID
    ? await guild.channels.fetch(STATUS_CHANNEL_ID).catch(() => null)
    : interaction.channel;
  if (!channel) return interaction.editReply('⚠️ I can\'t find the status channel. Check STATUS_CHANNEL_ID at the top of index.js.');

  const payload = statusPayload(open, guild);
  const recent = await channel.messages.fetch({ limit: 50 }).catch(() => null);
  const existing = recent?.find(m => m.author.id === client.user.id && m.embeds[0]?.title === 'Store Status');
  if (existing) await existing.edit(payload); else await channel.send(payload);

  const role = await getAlertRole(guild);
  await channel.send({
    content: `${role} ${open ? '🟢 We\'re now **OPEN**! Orders are being accepted.' : '🔴 We\'re now **CLOSED**. Orders are paused.'}`,
    allowedMentions: { roles: [role.id] },
  });

  // swap the circle in the channel name (Discord allows ~2 renames per 10 minutes)
  const base = channel.name.replace(/^(🟢|🔴)[│|]?/u, '');
  channel.setName(`${open ? '🟢' : '🔴'}│${base}`).catch(console.error);

  return interaction.editReply(`${open ? '🟢' : '🔴'} Store is now **${open ? 'OPEN' : 'CLOSED'}**.`);
}

// ---------- ticket ----------
function ticketButtons(state = 'unclaimed') {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('t_claim').setLabel('Claim').setEmoji('🙋').setStyle(ButtonStyle.Success).setDisabled(state !== 'unclaimed'),
    new ButtonBuilder().setCustomId('t_unclaim').setLabel('Unclaim').setEmoji('↩️').setStyle(ButtonStyle.Secondary).setDisabled(state !== 'claimed'),
    new ButtonBuilder().setCustomId('t_complete').setLabel('Complete').setEmoji('✅').setStyle(ButtonStyle.Primary).setDisabled(state !== 'claimed'),
    new ButtonBuilder().setCustomId('t_transcript').setLabel('Save Transcript').setEmoji('📄').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('t_delete').setLabel('Delete').setEmoji('🗑️').setStyle(ButtonStyle.Danger),
  );
}

// details = array of { name, value }; interaction must already be deferred
async function createTicket(interaction, method, service, details) {
  const guild = interaction.guild;
  const user = interaction.user;
  const unclaimed = getCat(guild, CAT_UNCLAIMED);
  const chef = getChef(guild);
  if (!unclaimed || !chef) return interaction.editReply('⚠️ The bot isn\'t set up yet. An admin needs to run `/setup`.');

  const existing = guild.channels.cache.find(ch =>
    ch.type === ChannelType.GuildText && ownerOf(ch) === user.id && ch.parentId !== getCat(guild, CAT_COMPLETED)?.id);
  if (existing) return interaction.editReply(`❌ You already have an open ticket: ${existing}`);

  const view = [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.AttachFiles, PermissionFlagsBits.EmbedLinks];
  const channel = await guild.channels.create({
    name: `order-${user.username}`.slice(0, 90),
    type: ChannelType.GuildText,
    parent: unclaimed.id,
    topic: `owner:${user.id}`,
    permissionOverwrites: [
      { id: guild.id, deny: [PermissionFlagsBits.ViewChannel] },
      { id: user.id, allow: view },
      { id: chef.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.ReadMessageHistory], deny: [PermissionFlagsBits.SendMessages] },
      ...(guild.roles.cache.has(ADMIN_ROLE_ID) ? [{ id: ADMIN_ROLE_ID, allow: view }] : []),
      { id: client.user.id, allow: [...view, PermissionFlagsBits.ManageChannels, PermissionFlagsBits.ManageMessages] },
    ],
  });

  const embed = new EmbedBuilder()
    .setColor(COLOR)
    .setAuthor({ name: 'Refuel', iconURL: client.user.displayAvatarURL({ size: 128 }) })
    .setTitle(`🍽️ New ${methodLabel(method)} Order`)
    .addFields(
      { name: 'Order Type', value: method === 'delivery' ? '🚗 Delivery' : '🛍️ Pick Up', inline: true },
      { name: 'Service', value: service, inline: true },
      { name: 'Customer', value: `<@${user.id}>`, inline: true },
      { name: 'Claimed By', value: 'Nobody yet', inline: true },
      ...details.map(field => ({ ...field, value: spoiler(field.value) })),
    )
    .setTimestamp();

  await channel.send({
    content: `<@${user.id}> <@&${CHEF_ROLE_ID}> a new order is ready to claim!`,
    embeds: [embed],
    components: [ticketButtons('unclaimed')],
    allowedMentions: { users: [user.id], roles: [CHEF_ROLE_ID] },
  });

  const activePercent = discountForService(service);
  const orderTotalField = details.find(field => field.name.toLowerCase() === 'order total');
  const orderTotal = parseOrderTotal(orderTotalField?.value);
  if (activePercent > 0 && orderTotal != null) {
    await updateTicketDiscount(channel, orderTotal, activePercent);
  }

  return interaction.editReply(`✅ Your ticket is open: ${channel}`);
}

// ---------- transcripts ----------
async function buildTranscript(channel) {
  let all = [], last;
  while (true) {
    const batch = await channel.messages.fetch({ limit: 100, ...(last && { before: last }) });
    if (!batch.size) break;
    all.push(...batch.values());
    last = batch.last().id;
    if (batch.size < 100) break;
  }
  all.reverse();
  const rows = all.map(m => {
    const embeds = m.embeds.map(e =>
      `<div class="embed"><b>${esc(e.title || '')}</b><br>${esc(e.description || '')}` +
      (e.fields || []).map(f => `<br><b>${esc(f.name)}:</b> ${esc(f.value)}`).join('') + `</div>`).join('');
    const atts = [...m.attachments.values()].map(a => `<div><a href="${esc(a.url)}">${esc(a.name)}</a></div>`).join('');
    return `<div class="msg"><img src="${m.author.displayAvatarURL({ size: 64 })}"><div><span class="name">${esc(m.author.tag)}</span> <span class="time">${m.createdAt.toLocaleString('en-US')}</span><div>${esc(m.content).replace(/\n/g, '<br>')}</div>${embeds}${atts}</div></div>`;
  }).join('');
  const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(channel.name)}</title><style>
body{background:#313338;color:#dbdee1;font-family:Arial,sans-serif;padding:20px}
.msg{display:flex;gap:12px;margin:14px 0}.msg img{width:40px;height:40px;border-radius:50%}
.name{font-weight:bold;color:#fff}.time{font-size:12px;color:#949ba4}
.embed{border-left:4px solid #ff7a00;background:#2b2d31;padding:8px 12px;margin-top:6px;border-radius:4px}
a{color:#00a8fc}</style></head><body><h2>#${esc(channel.name)}</h2>${rows}</body></html>`;
  return new AttachmentBuilder(Buffer.from(html, 'utf8'), { name: `${channel.name}.html` });
}

async function saveTranscript(channel, savedBy) {
  const guild = channel.guild;
  const tChan = guild.channels.cache.get(TRANSCRIPT_CHANNEL_ID) || await guild.channels.fetch(TRANSCRIPT_CHANNEL_ID).catch(() => null);
  if (!tChan) return false;
  const file = await buildTranscript(channel);
  const owner = ownerOf(channel);
  const embed = new EmbedBuilder()
    .setColor(COLOR)
    .setTitle('📄 Ticket Transcript')
    .addFields(
      { name: 'Ticket', value: `#${channel.name}`, inline: true },
      { name: 'Customer', value: owner ? `<@${owner}>` : 'Unknown', inline: true },
      { name: 'Saved By', value: `<@${savedBy}>`, inline: true },
    )
    .setTimestamp();
  await tChan.send({ embeds: [embed], files: [file] });
  return true;
}

// ---------- inactivity ----------
const snowTs = id => Number(BigInt(id) >> 22n) + 1420070400000;

// Decides what to do with one open ticket. Pure function so the rules are easy to check.
function inactivityAction(st, { now, lastMsgId, lastMsgTs, closable }) {
  if (st.reminderMsgId) {
    const replied = (lastMsgId && BigInt(lastMsgId) > BigInt(st.reminderMsgId)) || (st.keptAt || 0) > st.reminderAt;
    if (replied) return 'reset';
    return closable && !st.closeFailed && now - st.reminderAt >= INACTIVE_CLOSE_MS ? 'close' : 'none';
  }
  return now - Math.max(lastMsgTs, st.keptAt || 0) >= INACTIVE_REMIND_MS ? 'remind' : 'none';
}

async function closeForInactivity(ch) {
  // Never delete a ticket unless its transcript is safely saved.
  const saved = await saveTranscript(ch, client.user.id).catch(() => false);
  if (!saved) {
    feeState.inactivity[ch.id].closeFailed = true;
    saveFeeState();
    return console.error(`Could not save transcript for #${ch.name}; not closing it for inactivity.`);
  }
  const owner = ownerOf(ch);
  await ch.send('🔒 No one replied, so this ticket is being closed for inactivity. The transcript has been saved.').catch(() => {});
  if (owner) {
    const u = await client.users.fetch(owner).catch(() => null);
    await u?.send('🔒 Your ticket was closed because nobody replied for a while. If you still want your order, just open a new ticket.').catch(() => {});
  }
  delete feeState.inactivity[ch.id];
  delete feeState.photo[ch.id];
  saveFeeState();
  setTimeout(() => ch.delete('Closed for inactivity').catch(console.error), 5000);
}

async function checkTicketInactivity(ch, claimed) {
  const st = feeState.inactivity[ch.id] || {};
  const lastMsgId = ch.lastMessageId;
  const action = inactivityAction(st, {
    now: Date.now(), lastMsgId, closable: claimed,
    lastMsgTs: lastMsgId ? snowTs(lastMsgId) : ch.createdTimestamp,
  });
  if (action === 'none') return;
  if (action === 'reset') {
    delete st.reminderMsgId; delete st.reminderAt; delete st.closeFailed;
    feeState.inactivity[ch.id] = st;
    return saveFeeState();
  }
  if (action === 'close') return closeForInactivity(ch);

  // action === 'remind'
  const owner = ownerOf(ch);
  let msg;
  if (claimed) {
    const chefId = await findClaimer(ch);
    const ids = [chefId, owner].filter(Boolean);
    const row = new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId('keep_open').setLabel('Keep Ticket Open').setEmoji('⏳').setStyle(ButtonStyle.Primary));
    msg = await ch.send({
      content: `⏰ ${ids.map(id => `<@${id}>`).join(' ')} this ticket has been quiet for ${Math.round(INACTIVE_REMIND_MS / 60000)} minutes. Please reply or press **Keep Ticket Open**, or it will be closed for inactivity in ${Math.round(INACTIVE_CLOSE_MS / 60000)} minutes.`,
      components: [row], allowedMentions: { users: ids },
    });
  } else {
    // Nobody has claimed it yet: nudge the chefs, but never auto-close a customer who is just waiting.
    msg = await ch.send({
      content: `⏰ <@&${CHEF_ROLE_ID}> this order is still waiting for a chef to claim it!`,
      allowedMentions: { roles: [CHEF_ROLE_ID] },
    });
  }
  feeState.inactivity[ch.id] = { ...st, reminderMsgId: msg.id, reminderAt: Date.now() };
  saveFeeState();
}

let sweepingTickets = false;
async function sweepInactiveTickets() {
  if (sweepingTickets) return;
  sweepingTickets = true;
  try {
    for (const guild of client.guilds.cache.values()) {
      const unclaimed = getCat(guild, CAT_UNCLAIMED), claimedCat = getCat(guild, CAT_CLAIMED);
      for (const ch of guild.channels.cache.values()) {
        if (ch.type !== ChannelType.GuildText || !ownerOf(ch)) continue;
        const isClaimed = claimedCat && ch.parentId === claimedCat.id;
        if (!isClaimed && !(unclaimed && ch.parentId === unclaimed.id)) continue;
        await checkTicketInactivity(ch, !!isClaimed).catch(console.error);
      }
    }
  } finally { sweepingTickets = false; }
}

// ---------- setup ----------
async function runSetup(interaction) {
  const guild = interaction.guild;
  await guild.channels.fetch();
  await guild.roles.fetch();

  const chef = getChef(guild);
  if (!chef) return interaction.editReply(`⚠️ I can't find the chef role (ID ${CHEF_ROLE_ID}) in this server. Check the ID at the top of index.js.`);

  for (const name of [CAT_UNCLAIMED, CAT_CLAIMED, CAT_COMPLETED]) {
    if (!getCat(guild, name)) {
      await guild.channels.create({
        name, type: ChannelType.GuildCategory,
        permissionOverwrites: [
          { id: guild.id, deny: [PermissionFlagsBits.ViewChannel] },
          { id: chef.id, allow: [PermissionFlagsBits.ViewChannel] },
          { id: client.user.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.ManageChannels] },
        ],
      });
    }
  }

  await interaction.channel.send(panelPayload(guild.id));
  await interaction.editReply('✅ Setup complete. Panel posted here and categories created. Anyone with the chef role can claim tickets.');
}

// ---------- fix permissions on tickets that were claimed before the lock existed ----------
async function lockExisting(guild) {
  await guild.channels.fetch();
  await guild.roles.fetch();
  let fixed = 0, skipped = 0;
  // Unclaimed tickets: chefs can view but nobody can type until someone claims it.
  const unclaimedCat = getCat(guild, CAT_UNCLAIMED);
  if (unclaimedCat) {
    for (const ch of guild.channels.cache.filter(c => c.parentId === unclaimedCat.id && c.type === ChannelType.GuildText).values()) {
      await ch.permissionOverwrites.edit(CHEF_ROLE_ID, { ViewChannel: true, SendMessages: false, ReadMessageHistory: true }).catch(() => {});
      fixed++;
    }
  }
  for (const name of [CAT_CLAIMED, CAT_COMPLETED]) {
    const cat = getCat(guild, name);
    if (!cat) continue;
    const chans = guild.channels.cache.filter(c => c.parentId === cat.id && c.type === ChannelType.GuildText);
    for (const ch of chans.values()) {
      const first = await ch.messages.fetch({ limit: 5, after: '0' }).catch(() => null);
      const msg = first?.find(m => m.author.id === client.user.id && m.embeds[0]?.fields?.some(f => f.name === 'Claimed By'));
      const claimer = msg && getClaimer(msg);
      const claimerMember = claimer && await guild.members.fetch(claimer).catch(() => null);
      if (!claimerMember) { skipped++; continue; }
      await lockToClaimer(ch, claimerMember.id);
      fixed++;
    }
  }
  return { fixed, skipped };
}

// ---------- fee payment panel ----------
function feePanelPayload() {
  const embed = new EmbedBuilder()
    .setColor(COLOR)
    .setTitle('💳 Fee Payment')
    .setDescription('Your fee is due. Please fulfill the outstanding balance by clicking the button below.');
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('fee_pay').setLabel('Pay Now').setEmoji('💸').setStyle(ButtonStyle.Success));
  return { embeds: [embed], components: [row] };
}
const availableNetworks = () => NETWORKS.filter(n => n.address && n.address.trim());
const owes = fee => !!fee && fee.status === 'due' && Number(fee.amount) > 0;

// Confirm or reject a pending payment. Everything that decides the outcome happens
// before the first await, so two reviewers clicking at once can't both win.
async function resolveFeePayment(guild, chefId, approved, reviewer) {
  const fee = feeFor(chefId);
  const pending = fee?.pending;
  if (!pending) return null;
  delete fee.pending;
  let remaining = Number(fee.amount);
  if (approved) {
    remaining = Math.max(0, Math.round((remaining - Number(pending.amount)) * 100) / 100);
    fee.amount = remaining;
    fee.status = remaining > 0 ? 'due' : 'paid';
    fee.lastPaidAt = new Date().toISOString();
    fee.confirmedBy = reviewer.id;
  }
  saveFeeState();

  let roleNote = '';
  const cleared = approved && remaining === 0;
  if (cleared) {
    const chef = await guild.members.fetch(chefId).catch(() => null);
    if (chef) {
      const ok = await chef.roles.remove(DUE_ROLE_ID).then(() => true).catch(() => false);
      if (!ok) roleNote = '\n⚠️ I could not remove the fee role. Move my bot role above it and give me Manage Roles, then remove it by hand.';
    }
  }

  const summary = approved
    ? `✅ Confirmed by <@${reviewer.id}> — ${money(pending.amount)} received from <@${chefId}>.${remaining > 0 ? ` Remaining balance: ${money(remaining)}.` : ' Fee role removed.'}${roleNote}`
    : `❌ Marked NOT received by <@${reviewer.id}> for <@${chefId}>.`;

  // Update every reviewer's DM so nobody clicks a stale button.
  for (const d of pending.dms || []) {
    try {
      const user = await client.users.fetch(d.userId);
      const dm = await user.createDM();
      const msg = await dm.messages.fetch(d.messageId);
      await msg.edit({ content: summary, components: [] });
    } catch {}
  }

  // Tell the chef.
  const chefUser = await client.users.fetch(chefId).catch(() => null);
  if (chefUser) {
    const text = approved
      ? (remaining > 0
        ? `✅ Your payment of ${money(pending.amount)} was confirmed. You still owe **${money(remaining)}** — use **Pay Now** in <#${FEE_DESTINATION_CHANNEL_ID}>.`
        : '✅ Your payment was confirmed and your fee role has been removed. Thank you!')
      : `❌ Your payment could not be confirmed as received. Double-check the transaction and press **Pay Now** in <#${FEE_DESTINATION_CHANNEL_ID}> to submit it again.`;
    await chefUser.send(text).catch(() => {});
  }
  return { summary, remaining };
}

// ---------- commands ----------
const inviteCmd = name => new SlashCommandBuilder().setName(name).setDescription('See invite stats for yourself or another member')
  .addUserOption(o => o.setName('user').setDescription('Member to check (default: you)')).toJSON();
const COMMANDS = [
  new SlashCommandBuilder().setName('setup').setDescription('Build the ticket categories and post the order panel here')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator).toJSON(),
  new SlashCommandBuilder().setName('fixtickets').setDescription('Fix claimed-ticket permissions: only the claimer and ticket owner can view').toJSON(),
  new SlashCommandBuilder().setName('close').setDescription('Save transcripts and delete tickets in the Completed category')
    .addStringOption(o => o.setName('tickets').setDescription('Which completed tickets to delete').setRequired(true)
      .addChoices({ name: 'Delete all tickets', value: 'all' }, { name: 'Delete only confirmed tickets', value: 'confirmed' })).toJSON(),
  new SlashCommandBuilder().setName('active').setDescription('Set the store to OPEN (green circle)').toJSON(),
  new SlashCommandBuilder().setName('inactive').setDescription('Set the store to CLOSED (red circle)').toJSON(),
  new SlashCommandBuilder().setName('feetime').setDescription('Calculate chef fees and announce that they are due')
    .addStringOption(o => o.setName('week').setDescription('Which week to bill (default: this week)').addChoices({ name: 'This week', value: 'this' }, { name: 'Last week', value: 'last' }))
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator).toJSON(),
  new SlashCommandBuilder().setName('confirmtoday').setDescription('Ask customers to confirm every completed ticket that was opened today')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator).toJSON(),
  new SlashCommandBuilder().setName('addearnings').setDescription('Manually add (or subtract) a chef\'s completed customer-paid total')
    .addUserOption(o => o.setName('chef').setDescription('Chef to credit').setRequired(true))
    .addNumberOption(o => o.setName('amount').setDescription('Customer-paid dollars to add (negative to correct a mistake)').setRequired(true).setMinValue(-100000).setMaxValue(100000))
    .addStringOption(o => o.setName('week').setDescription('Which week to add it to (default: this week)').addChoices({ name: 'This week', value: 'this' }, { name: 'Last week', value: 'last' }))
    .addStringOption(o => o.setName('note').setDescription('Optional note, e.g. which deleted tickets').setMaxLength(200))
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator).toJSON(),
  new SlashCommandBuilder().setName('feepanel').setDescription('Post the fee payment panel in this channel')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator).toJSON(),
  new SlashCommandBuilder().setName('history').setDescription('View a customer’s completed order history')
    .addUserOption(o => o.setName('user').setDescription('Customer to look up').setRequired(true)).toJSON(),
  new SlashCommandBuilder().setName('test').setDescription('Test the fast-claim detector on a chef without removing their role')
    .addUserOption(o => o.setName('chef').setDescription('Chef to run the detector test on').setRequired(true))
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator).toJSON(),
  new SlashCommandBuilder().setName('sendrewardemblem').setDescription('Post the customer rewards announcement in the rewards channel')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator).toJSON(),
  inviteCmd('invites'),
  inviteCmd('invite'),
  new SlashCommandBuilder().setName('giveaway').setDescription('Start the invite giveaway with a live leaderboard (ends Wednesday next week by default)')
    .addChannelOption(o => o.setName('channel').setDescription('Use an existing text channel instead of creating one').addChannelTypes(ChannelType.GuildText))
    .addStringOption(o => o.setName('ends').setDescription('Optional end date as YYYY-MM-DD (ends 11:59 PM that day). Default: Wednesday next week'))
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator).toJSON(),
  new SlashCommandBuilder().setName('invitecheck').setDescription('Check the invite tracker and list joins where no inviter was found')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator).toJSON(),
  new SlashCommandBuilder().setName('invitefix').setDescription('Manually credit a join the tracker missed to whoever invited them')
    .addUserOption(o => o.setName('member').setDescription('The person who joined').setRequired(true))
    .addUserOption(o => o.setName('inviter').setDescription('The member who invited them').setRequired(true))
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator).toJSON(),
  new SlashCommandBuilder().setName('giveaway-end').setDescription('End the invite giveaway and announce the winners')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator).toJSON(),
  new SlashCommandBuilder().setName('cleardue').setDescription('Forgive unpaid fees and remove the fee role (everyone, or just one chef)')
    .addUserOption(o => o.setName('chef').setDescription('Only clear this chef (leave empty to clear everyone)'))
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator).toJSON(),
  new SlashCommandBuilder().setName('roledue').setDescription('Give the fee role to everyone who currently has a fee due')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator).toJSON(),
  new SlashCommandBuilder().setName('chef-stats').setDescription('View a chef’s completed customer-paid total and fee (5%, $5 min)')
    .addUserOption(o => o.setName('chef').setDescription('Chef to look up').setRequired(true))
    .addStringOption(o => o.setName('week').setDescription('Which week (default: this week)').addChoices({ name: 'This week', value: 'this' }, { name: 'Last week', value: 'last' }))
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator).toJSON(),
  new SlashCommandBuilder().setName('remove').setDescription('Remove things from a chef')
    .addSubcommand(sub => sub.setName('fee').setDescription('Remove ALL of a chef\'s dues and take off their fee role')
      .addUserOption(o => o.setName('user').setDescription('Chef whose fees to remove').setRequired(true)))
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator).toJSON(),
  new SlashCommandBuilder().setName('chefstats').setDescription('See fee totals and what chefs owe')
    .addSubcommand(sub => sub.setName('all').setDescription('List every chef with what they owe and their lifetime fees'))
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator).toJSON(),
  new SlashCommandBuilder().setName('profit').setDescription('Add up all chef fees (total profit from fees)')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator).toJSON(),
  new SlashCommandBuilder().setName('embed').setDescription('Post your message as an embed (supports **bold**, *italic*, etc.)')
    .addStringOption(o => o.setName('message').setDescription('Embed text. Use **text** for bold and \\n for a new line').setRequired(true).setMaxLength(4000))
    .addStringOption(o => o.setName('title').setDescription('Optional title').setMaxLength(256))
    .addChannelOption(o => o.setName('channel').setDescription('Where to post it (default: this channel)').addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement))
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator).toJSON(),
  new SlashCommandBuilder()
    .setName('discount')
    .setDescription('Set the active discount for all open and future tickets')
    .addNumberOption(option =>
      option.setName('percent')
        .setDescription('Discount percentage (0 disables the discount)')
        .setRequired(true)
        .setMinValue(0)
        .setMaxValue(100))
    .toJSON(),
];

client.once(Events.ClientReady, async c => {
  console.log(`Logged in as ${c.user.tag}`);
  for (const g of c.guilds.cache.values()) await g.commands.set(COMMANDS).catch(console.error);
  for (const g of c.guilds.cache.values()) {
    if (!(await cacheInvites(g))) console.warn(`Can't read invites in ${g.name}. Give the bot "Manage Server" so the invite tracker works.`);
  }
  for (const g of c.guilds.cache.values()) {
    await notifyExistingRewardHolders(g).catch(console.error);
    for (const userId of Object.keys(feeState.clientHistory)) {
      await syncCustomerRewards(g, userId).catch(console.error);
    }
  }
  setInterval(() => refreshGiveaway().catch(console.error), 5 * 60 * 1000);
  checkGiveawayEnd().catch(console.error);
  setInterval(() => checkGiveawayEnd().catch(console.error), 30 * 1000); // auto-ends the giveaway at its end time
  setInterval(() => sweepInactiveTickets().catch(console.error), 60 * 1000);
});
client.on(Events.GuildCreate, g => g.commands.set(COMMANDS).catch(console.error));

// ---------- invite tracker + giveaway ----------
const inviteCache = new Map(); // guildId -> Map(code -> { uses, maxUses, inviterId })
let joinQueue = Promise.resolve();
const snapshotInvites = invites => new Map(invites.map(i => [i.code, { uses: i.uses ?? 0, maxUses: i.maxUses ?? 0, inviterId: i.inviter?.id || null }]));

async function cacheInvites(guild) {
  const invites = await guild.invites.fetch().catch(() => null);
  if (!invites) return false;
  inviteCache.set(guild.id, snapshotInvites(invites));
  return true;
}

const wait = ms => new Promise(r => setTimeout(r, ms));
const inviteCredits = new Map(); // guildId -> [{ code, inviterId, at }] extra uses spotted while handling another join

// One look at the invite list: which invites gained uses since the last look? One entry per use.
async function diffInvites(guild) {
  const before = inviteCache.get(guild.id) || new Map();
  const fresh = await guild.invites.fetch().catch(() => null);
  if (!fresh) return null;
  const increased = [], usedUp = [];
  for (const [code, old] of before) {
    const now = fresh.get(code);
    if (now) { for (let i = 0; i < (now.uses ?? 0) - old.uses; i++) increased.push({ code, inviterId: old.inviterId }); }
    else if (old.maxUses && old.uses + 1 >= old.maxUses) usedUp.push({ code, inviterId: old.inviterId }); // limited-use invite got used up and vanished
  }
  let used = increased.length ? increased : usedUp;
  if (!used.length) { // an invite created and used before we ever saw it
    used = [];
    for (const [code, now] of fresh) if (!before.has(code)) for (let i = 0; i < (now.uses ?? 0); i++) used.push({ code, inviterId: now.inviter?.id || null });
  }
  inviteCache.set(guild.id, snapshotInvites(fresh));
  return used;
}
// Discord can take a moment to update an invite's use count after someone joins, so look a few times.
async function lookupInvites(guild) {
  for (const delay of [0, 1500, 3500]) {
    if (delay) await wait(delay);
    const used = await diffInvites(guild);
    if (used === null) return []; // can't read invites at all
    if (used.length) return used;
  }
  return [];
}
// Which invite did this member use? Also handles several people joining at nearly the same moment.
async function claimInvite(guild) {
  const left = (inviteCredits.get(guild.id) || []).filter(c => Date.now() - c.at < 20000);
  if (left.length) { const c = left.shift(); inviteCredits.set(guild.id, left); return c; }
  const used = await lookupInvites(guild);
  if (!used.length) return null;
  inviteCredits.set(guild.id, used.slice(1).map(c => ({ ...c, at: Date.now() })));
  return used[0];
}

async function handleJoin(member) {
  const guild = member.guild;
  const prev = inviteState.joins[member.id];
  if (prev) { // rejoin: the original inviter keeps the credit, it is never counted twice
    prev.left = false; delete prev.leftAt;
    saveInviteState();
    await claimInvite(guild).catch(() => {}); // keeps the invite list in sync
    return scheduleGiveawayRefresh();
  }
  let inviterId = null, code = null;
  if (member.user.bot) { // bots don't use invites, so check who added them in the audit log
    await wait(1500);
    const logs = await guild.fetchAuditLogs({ type: AuditLogEvent.BotAdd, limit: 5 }).catch(() => null);
    inviterId = logs?.entries.find(e => e.target?.id === member.id)?.executor?.id || null;
  } else {
    const used = await claimInvite(guild).catch(() => null);
    inviterId = used?.inviterId || null; code = used?.code || null;
  }
  const ageDays = (Date.now() - member.user.createdTimestamp) / 86400000;
  inviteState.joins[member.id] = {
    tag: member.user.username, inviterId, code, joinedAt: Date.now(),
    bot: member.user.bot, alt: !member.user.bot && ageDays < ALT_ACCOUNT_AGE_DAYS, left: false,
  };
  saveInviteState();
  scheduleGiveawayRefresh();
}
client.on(Events.GuildMemberAdd, member => { joinQueue = joinQueue.then(() => handleJoin(member)).catch(console.error); });
client.on(Events.GuildMemberRemove, member => {
  const rec = inviteState.joins[member.id];
  if (!rec || rec.left) return;
  rec.left = true; rec.leftAt = Date.now();
  saveInviteState();
  scheduleGiveawayRefresh();
});
client.on(Events.InviteCreate, inv => {
  const gid = inv.guild?.id;
  if (!gid) return;
  if (!inviteCache.has(gid)) inviteCache.set(gid, new Map());
  inviteCache.get(gid).set(inv.code, { uses: inv.uses ?? 0, maxUses: inv.maxUses ?? 0, inviterId: inv.inviter?.id || null });
});

// Per-person numbers. Every joined account lands in exactly one bucket: bot, alt/new account, left, or real.
function inviteStats(userId, since = 0) {
  const s = { total: 0, valid: 0, left: 0, alts: 0, bots: 0, flagged: [] };
  for (const r of Object.values(inviteState.joins)) {
    if (r.inviterId !== userId || r.joinedAt < since) continue;
    s.total++;
    if (r.bot) { s.bots++; s.flagged.push(`🤖 ${r.tag}`); }
    else if (r.alt) { s.alts++; s.flagged.push(`🆕 ${r.tag}`); }
    else if (r.left) s.left++;
    else s.valid++;
  }
  return s;
}
// Most real invites first; on a tie, whoever reached that number first ranks higher.
function inviteLeaderboard(since = 0) {
  const by = {};
  for (const r of Object.values(inviteState.joins)) {
    if (!r.inviterId || r.joinedAt < since || r.bot || r.alt || r.left) continue;
    const e = (by[r.inviterId] ||= { id: r.inviterId, valid: 0, lastAt: 0 });
    e.valid++; e.lastAt = Math.max(e.lastAt, r.joinedAt);
  }
  return Object.values(by).sort((a, b) => b.valid - a.valid || a.lastAt - b.lastAt);
}
async function topInviters(guild, n, since = 0) {
  const out = [];
  for (const e of inviteLeaderboard(since)) {
    if (out.length >= n) break;
    const m = guild.members.cache.get(e.id) || await guild.members.fetch(e.id).catch(() => null);
    if (m && !m.user.bot) out.push(e); // people who left the server can't win
  }
  return out;
}

// ---- giveaway end time helpers (all times use TIMEZONE) ----
function tzOffsetMs(date, tz) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
    timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
  }).formatToParts(date).map(x => [x.type, x.value]));
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - date.getTime();
}
function endOfDayIn(tz, y, m, d) { // 11:59 PM on that calendar day in tz, as a unix ms timestamp
  const guess = Date.UTC(y, m - 1, d, 23, 59, 0);
  let t = guess - tzOffsetMs(new Date(guess), tz);
  t = guess - tzOffsetMs(new Date(t), tz); // second pass handles daylight-saving edges
  return t;
}
function wednesdayNextWeekEnd() {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: TIMEZONE, year: 'numeric', month: '2-digit', day: '2-digit' })
    .formatToParts(new Date()).map(x => [x.type, x.value]));
  const today = new Date(Date.UTC(+p.year, +p.month - 1, +p.day));
  const toNextMonday = ((8 - today.getUTCDay()) % 7) || 7;
  const wed = new Date(today.getTime() + (toNextMonday + 2) * 86400000);
  return endOfDayIn(TIMEZONE, wed.getUTCFullYear(), wed.getUTCMonth() + 1, wed.getUTCDate());
}
function parseGiveawayEnd(text) {
  if (!text) return wednesdayNextWeekEnd();
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text.trim());
  if (!m) return null;
  const t = endOfDayIn(TIMEZONE, +m[1], +m[2], +m[3]);
  return t > Date.now() ? t : null;
}

// Ends the giveaway, locks the leaderboard, and announces the winners. Used by /giveaway-end and the auto-end timer.
async function endGiveaway(guild) {
  const g = inviteState.giveaway;
  if (!g || g.ended) return null;
  const top = await topInviters(guild, 3, g.startedAt);
  g.ended = true; g.endedAt = Date.now();
  saveInviteState();
  await refreshGiveaway(true).catch(console.error);
  const winners = top.length
    ? top.map((e, i) => `${MEDALS[i]} <@${e.id}> — **${e.valid}** invites → **${PRIZES[i]}**`).join('\n')
    : 'Nobody got any real invites this time.';
  const ch = await guild.channels.fetch(g.channelId).catch(() => null);
  await ch?.send({ content: `🏁 **The invite giveaway has ended!**\n\n${winners}\n\nCongrats! 🎉 Open a ticket to claim your prize.`, allowedMentions: { users: top.map(e => e.id) } });
  return winners;
}
async function checkGiveawayEnd() {
  const g = inviteState.giveaway;
  if (!g || g.ended || !g.endsAt || Date.now() < g.endsAt) return;
  const guild = client.guilds.cache.get(g.guildId);
  if (guild) await endGiveaway(guild);
}

const PRIZES = ['5 FREE ORDERS', '3 FREE ORDERS', '1 FREE ORDER'];
const MEDALS = ['🥇', '🥈', '🥉'];
async function giveawayEmbed(guild) {
  const g = inviteState.giveaway;
  const top = await topInviters(guild, 5, g.startedAt);
  const badges = [...MEDALS, '4️⃣', '5️⃣'];
  const lines = [];
  for (let i = 0; i < 5; i++) {
    const e = top[i];
    if (!e) { lines.push(`${badges[i]} *open spot — it could be you!*`); continue; }
    let line = `${badges[i]} <@${e.id}> — **${e.valid}** invite${e.valid === 1 ? '' : 's'}`;
    if (i >= 3 && !g.ended) line += ` · **${top[2].valid - e.valid + 1}** more to take 🥉`;
    lines.push(line);
  }
  return new EmbedBuilder()
    .setColor(g.ended ? 0x808080 : COLOR)
    .setTitle(g.ended ? '🏁 INVITE GIVEAWAY — ENDED' : '🎁 INVITE GIVEAWAY — WIN FREE FOOD ORDERS')
    .setDescription([
      '**All you need to do is invite.** No tickets, no luck — the most invites wins, top to bottom.',
      '',
      '🥇 **1st place — 5 FREE ORDERS**',
      '🥈 **2nd place — 3 FREE ORDERS**',
      '🥉 **3rd place — 1 FREE ORDER**',
      '',
      'That\'s **9 free orders** up for grabs, just for sharing the server. Dinner, handled. 🍔',
      ...(g.endsAt ? ['', `⏰ **${g.ended ? 'Ended' : 'Ends'}:** <t:${Math.floor((g.ended ? (g.endedAt || g.endsAt) : g.endsAt) / 1000)}:F> (<t:${Math.floor((g.ended ? (g.endedAt || g.endsAt) : g.endsAt) / 1000)}:R>)`] : []),
    ].join('\n'))
    .addFields(
      { name: g.ended ? '🏆 Final Top 5' : '📊 Live Leaderboard — Top 5', value: lines.join('\n') },
      { name: '📜 How it works', value: [
        '• Make your own invite link (Invite People) and share it',
        `• Only **real** invites count: accounts older than ${ALT_ACCOUNT_AGE_DAYS} days that stay in the server`,
        '• Alts, bots and people who leave don\'t count',
        '• Check your count anytime with `/invites`',
        '• 4th and 5th: you\'re closer than you think 👀',
      ].join('\n') },
    )
    .setFooter({ text: g.ended ? 'This giveaway has ended' : 'Live leaderboard • updates automatically' })
    .setTimestamp();
}

let giveawayTimer = null, giveawayLast = '';
function scheduleGiveawayRefresh() {
  const g = inviteState.giveaway;
  if (giveawayTimer || !g?.messageId || g.ended) return;
  giveawayTimer = setTimeout(() => { giveawayTimer = null; refreshGiveaway().catch(console.error); }, 5000);
}
async function refreshGiveaway(force = false) {
  const g = inviteState.giveaway;
  if (!g?.messageId || (g.ended && !force)) return;
  const guild = client.guilds.cache.get(g.guildId);
  if (!guild) return;
  const ch = await guild.channels.fetch(g.channelId).catch(() => null);
  const msg = await ch?.messages.fetch(g.messageId).catch(() => null);
  if (!msg) return;
  const embed = await giveawayEmbed(guild);
  const key = JSON.stringify(embed.toJSON().fields) + g.ended;
  if (key === giveawayLast) return;
  giveawayLast = key;
  await msg.edit({ embeds: [embed] });
}

// ---------- anti-raid protection + moderation prefix commands ----------
const spamWindows = new Map();
const SPAM_MESSAGE_LIMIT = 8;
const SPAM_WINDOW_MS = 5000;
const SPAM_TIMEOUT_MS = 60 * 60 * 1000;

async function handleAntiSpam(message) {
  if (!message.guild || message.author.bot || message.webhookId || !message.member) return false;

  const member = message.member;
  // Do not rate-limit moderators or administrators.
  if (member.permissions.has(PermissionFlagsBits.Administrator) ||
      member.permissions.has(PermissionFlagsBits.ManageMessages)) return false;

  const key = `${message.guild.id}:${message.author.id}`;
  const now = Date.now();
  const recent = (spamWindows.get(key) || []).filter(ts => now - ts <= SPAM_WINDOW_MS);
  recent.push(now);
  spamWindows.set(key, recent);

  if (recent.length < SPAM_MESSAGE_LIMIT) return false;

  spamWindows.delete(key);
  if (!member.moderatable) {
    await message.channel.send(
      `⚠️ <@${member.id}> is sending messages too quickly, but I couldn't apply the timeout. Check that I have **Moderate Members** permission and my role is above theirs.`
    ).catch(() => {});
    return true;
  }

  const timedOut = await member.timeout(SPAM_TIMEOUT_MS, 'Anti-raid: message spam detected')
    .then(() => true).catch(error => {
      console.error('Anti-spam timeout failed:', error);
      return false;
    });

  if (timedOut) {
    await message.channel.send({
      content: `🛡️ <@${member.id}> was timed out for **1 hour** for spamming messages.`,
      allowedMentions: { users: [member.id] },
    }).catch(() => {});
  }
  return true;
}

async function handleHardbanCommand(message) {
  if (!message.guild || message.author.bot || !/^,hardban(?:\s|$)/i.test(message.content)) return false;

  if (!message.member.permissions.has(PermissionFlagsBits.BanMembers) &&
      !message.member.permissions.has(PermissionFlagsBits.Administrator)) {
    await message.reply('❌ You need **Ban Members** or **Administrator** to use this command.');
    return true;
  }

  if (!message.guild.members.me?.permissions.has(PermissionFlagsBits.BanMembers)) {
    await message.reply('❌ I need the **Ban Members** permission to do that.');
    return true;
  }

  const parts = message.content.trim().split(/\s+/);
  const userId = parts[1];
  if (!userId || !/^\d{17,20}$/.test(userId)) {
    await message.reply('Usage: `,hardban <userID> [reason]`\nExample: `,hardban 123456789012345678 Ban evasion`');
    return true;
  }

  const reason = parts.slice(2).join(' ') || `Hardban requested by ${message.author.tag} (${message.author.id})`;
  try {
    // Guild ban by ID also works when the account is not currently in the server.
    await message.guild.members.ban(userId, {
      reason: `${reason} | Requested by ${message.author.tag} (${message.author.id})`,
      deleteMessageSeconds: 0,
    });
    await message.reply({
      content: `🔨 Successfully hardbanned user ID **${userId}**.`,
      allowedMentions: { parse: [] },
    });
  } catch (error) {
    console.error('Hardban command failed:', error);
    await message.reply('❌ I could not ban that ID. Check that the ID is correct and that the bot has **Ban Members** permission.').catch(() => {});
  }
  return true;
}

async function handleNukeCommand(message) {
  if (!message.guild || message.author.bot || !message.content.startsWith(',nuke')) return false;

  if (!message.member.permissions.has(PermissionFlagsBits.ManageMessages) &&
      !message.member.permissions.has(PermissionFlagsBits.Administrator)) {
    await message.reply('❌ You need **Manage Messages** or **Administrator** to use this command.');
    return true;
  }

  const parts = message.content.trim().split(/\s+/);
  if (parts.length !== 2 || !/^\d+$/.test(parts[1])) {
    await message.reply('Usage: `,nuke 25` (choose a number from 1 to 100).');
    return true;
  }

  const count = Number(parts[1]);
  if (!Number.isInteger(count) || count < 1 || count > 100) {
    await message.reply('❌ Choose a number from **1 to 100**.');
    return true;
  }

  if (!message.channel.permissionsFor(message.guild.members.me)?.has(PermissionFlagsBits.ManageMessages)) {
    await message.reply('❌ I need **Manage Messages** in this channel.');
    return true;
  }

  try {
    // Fetch up to 100 messages before the command, so the command itself is never counted.
    const fetched = await message.channel.messages.fetch({ limit: count, before: message.id });
    const targets = [...fetched.values()]
      .sort((a, b) => b.createdTimestamp - a.createdTimestamp)
      .slice(0, count);

    if (!targets.length) {
      await message.reply('There are no previous messages here to delete.');
      return true;
    }

    const cutoff = Date.now() - 14 * 24 * 60 * 60 * 1000;
    const recent = targets.filter(msg => msg.createdTimestamp > cutoff);
    const old = targets.filter(msg => msg.createdTimestamp <= cutoff);

    let deleted = 0;
    if (recent.length === 1) {
      await recent[0].delete();
      deleted++;
    } else if (recent.length > 1) {
      const removed = await message.channel.bulkDelete(recent, true);
      deleted += removed.size;
    }
    for (const oldMessage of old) {
      await oldMessage.delete().then(() => deleted++).catch(() => {});
    }

    const response = await message.channel.send(
      `🧹 Deleted **${deleted} of ${targets.length}** previous messages.`
    );
    setTimeout(() => response.delete().catch(() => {}), 8000);
    await message.delete().catch(() => {});
  } catch (error) {
    console.error('Nuke command failed:', error);
    await message.reply('❌ I could not delete those messages. Check my **Manage Messages** permission.').catch(() => {});
  }
  return true;
}

// ---------- customer photo ----------
client.on(Events.MessageCreate, async m => {
  try {
    if (!m.guild || m.author.bot) return;
    if (await handleHardbanCommand(m)) return;
    if (await handleNukeCommand(m)) return;
    await handleAntiSpam(m);
  } catch (err) { console.error(err); }
});

// ---------- interactions ----------
client.on(Events.InteractionCreate, async interaction => {
  try {
    // ----- slash commands -----
    if (interaction.isChatInputCommand()) {
      if (interaction.commandName === 'setup') {
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        return runSetup(interaction);
      }
      if (interaction.commandName === 'fixtickets') {
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        const isAdminUser = interaction.member.permissions.has(PermissionFlagsBits.Administrator) || interaction.member.roles.cache.has(ADMIN_ROLE_ID);
        if (!isAdminUser) return interaction.editReply('❌ Only admins can use this command.');
        const { fixed, skipped } = await lockExisting(interaction.guild);
        return interaction.editReply(`🔒 Updated **${fixed}** ticket(s): only the assigned chef and ticket owner can view claimed tickets. Skipped **${skipped}** (no claimer found).`);
      }
      if (interaction.commandName === 'close') {
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        if (!isFeeAdmin(interaction.member)) return interaction.editReply('❌ Only admins can use this command.');
        const force = interaction.options.getString('tickets') === 'all';
        const guild = interaction.guild;
        await guild.channels.fetch();
        const completed = getCat(guild, CAT_COMPLETED);
        if (!completed) return interaction.editReply('⚠️ I can\'t find the Completed category. Run `/setup` first.');
        const tickets = guild.channels.cache.filter(c => c.type === ChannelType.GuildText && c.parentId === completed.id);
        if (!tickets.size) return interaction.editReply('Nothing to close — there are no completed tickets.');
        let closed = 0, skipped = 0, waiting = 0;
        for (const ticket of tickets.values()) {
          // Tickets the customer hasn't confirmed yet stay open, so their earnings aren't lost.
          if (!force && !feeState.completedTickets[ticket.id]) { waiting++; continue; }
          // Only delete a ticket once its transcript is safely saved.
          const saved = await saveTranscript(ticket, interaction.user.id).catch(() => false);
          if (!saved) { skipped++; continue; }
          const gone = await ticket.delete(`Completed ticket closed by ${interaction.user.tag}`).then(() => true).catch(() => false);
          if (gone) { closed++; delete feeState.pendingConfirms[ticket.id]; delete feeState.photo[ticket.id]; } else skipped++;
        }
        saveFeeState();
        const summary = `🗑️ Closed **${closed}** completed ticket(s); transcripts saved to <#${TRANSCRIPT_CHANNEL_ID}>.${waiting ? `\n⏳ Left **${waiting}** open because the customer hasn't confirmed yet (choose **Delete all tickets** to close them anyway).` : ''}${skipped ? `\n⚠️ Skipped **${skipped}** that I couldn't save or delete (check the transcript channel ID and my Manage Channels permission).` : ''}`;
        // The bulk close can take long enough for Discord's interaction webhook message/token to expire.
        // Try the deferred response first, then a follow-up, then post the result in the command channel.
        try {
          return await interaction.editReply({ content: summary });
        } catch (editError) {
          console.warn('[close] Could not edit interaction reply:', editError.code || editError.message);
          try {
            return await interaction.followUp({ content: summary, flags: MessageFlags.Ephemeral });
          } catch (followUpError) {
            console.warn('[close] Could not send interaction follow-up:', followUpError.code || followUpError.message);
            return interaction.channel.send({ content: `${interaction.user}, ${summary}` }).catch(sendError => {
              console.error('[close] Could not send completion summary:', sendError);
              return null;
            });
          }
        }
      }
      if (interaction.commandName === 'confirmtoday') {
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        if (!isFeeAdmin(interaction.member)) return interaction.editReply('❌ Only admins can use this command.');
        const guild = interaction.guild;
        await guild.channels.fetch();
        const completed = getCat(guild, CAT_COMPLETED);
        if (!completed) return interaction.editReply('⚠️ I can\'t find the Completed category.');
        const today = dayKey(new Date());
        const tickets = guild.channels.cache.filter(c => c.type === ChannelType.GuildText && c.parentId === completed.id && dayKey(c.createdAt) === today);
        if (!tickets.size) return interaction.editReply('No completed tickets were opened today.');
        let asked = 0, counted = 0, waiting = 0, skipped = 0;
        for (const t of tickets.values()) {
          if (feeState.completedTickets[t.id]) { counted++; continue; }
          if (feeState.pendingConfirms[t.id]) { waiting++; continue; }
          const chefId = await findClaimer(t);
          const owner = ownerOf(t);
          if (!chefId || !owner) { skipped++; continue; }
          await askCustomerToConfirm(t, chefId, owner).then(() => asked++).catch(() => skipped++);
        }
        return interaction.editReply(`📨 Today's completed tickets (${today}):\nCustomers pinged to confirm: **${asked}**\nAlready confirmed: **${counted}**\nAlready waiting on the customer: **${waiting}**\nSkipped (no claimer or customer found): **${skipped}**`);
      }
      if (interaction.commandName === 'addearnings') {
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        if (!isFeeAdmin(interaction.member)) return interaction.editReply('❌ Only admins can use this command.');
        const chefUser = interaction.options.getUser('chef');
        const amount = interaction.options.getNumber('amount');
        const week = weekFromOption(interaction.options.getString('week') || 'this');
        const note = interaction.options.getString('note') || '';
        feeState.earnings[week] ||= {};
        const before = Number(feeState.earnings[week][chefUser.id] || 0);
        const after = Math.max(0, Math.round((before + amount) * 100) / 100);
        feeState.earnings[week][chefUser.id] = after;
        (feeState.manualAdjustments ||= []).push({ chefId: chefUser.id, amount, week, note, by: interaction.user.id, at: new Date().toISOString() });
        saveFeeState();
        return interaction.editReply(`✅ ${amount >= 0 ? 'Added' : 'Subtracted'} **${money(Math.abs(amount))}** for ${chefUser.tag}.\nWeek starting **${week}**: ${money(before)} → **${money(after)}** (fee: ${money(weeklyFee(after))})${note ? `\nNote: ${note}` : ''}`);
      }
      if (interaction.commandName === 'chef-stats') {
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        if (!isFeeAdmin(interaction.member)) return interaction.editReply('❌ Only admins can view chef stats.');
        const chefUser = interaction.options.getUser('chef');
        const which = interaction.options.getString('week') || 'this';
        const week = weekFromOption(which);
        const total = Number(feeState.earnings[week]?.[chefUser.id] || 0);
        const fee = weeklyFee(total);
        const allTime = Object.values(feeState.earnings).reduce((sum, w) => sum + Number(w[chefUser.id] || 0), 0);
        const due = feeFor(chefUser.id);
        return interaction.editReply(`📊 **Chef stats for ${chefUser.tag}**\nWeek starting **${week}** (Mon–Sun, UTC) — ${which === 'last' ? 'last week' : 'this week'}\nCompleted customer-paid total: **${money(total)}**\nFee for that week (5%, $5 min): **${money(fee)}**\nAll recorded weeks: **${money(allTime)}**\nCurrent fee status: **${due?.status === 'due' ? `Due (${money(due.amount)})` : 'Not marked due'}**`);
      }
      if (interaction.commandName === 'remove' && interaction.options.getSubcommand() === 'fee') {
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        if (!isFeeAdmin(interaction.member)) return interaction.editReply('❌ Only admins can remove fees.');
        const target = interaction.options.getUser('user');
        const f = feeFor(target.id);
        const removedAmount = Number(f?.amount) || 0;
        const hadDue = !!f && (f.status === 'due' || removedAmount > 0);
        const staleDms = f?.pending?.dms || [];
        if (f) {
          delete f.pending;
          // amount 0 + billed kept, so a later /feetime won't bill the same orders again
          if (hadDue) Object.assign(f, { status: 'waived', amount: 0, waivedAt: new Date().toISOString(), waivedBy: interaction.user.id });
          saveFeeState();
        }
        const member = await interaction.guild.members.fetch(target.id).catch(() => null);
        let roleNote = '';
        if (member?.roles.cache.has(DUE_ROLE_ID)) {
          const ok = await member.roles.remove(DUE_ROLE_ID, `Fee removed by ${interaction.user.tag}`).then(() => true).catch(() => false);
          roleNote = ok ? '\nFee role removed.' : '\n⚠️ I could not remove the fee role. Move my bot role above it and give me Manage Roles.';
        }
        for (const d of staleDms) {
          try {
            const dm = await (await client.users.fetch(d.userId)).createDM();
            await (await dm.messages.fetch(d.messageId)).edit({ content: `ℹ️ This fee was removed by <@${interaction.user.id}>. No confirmation needed.`, components: [] });
          } catch {}
        }
        if (!hadDue && !roleNote) return interaction.editReply(`<@${target.id}> had no fee due and no fee role.`);
        if (hadDue) await target.send('🎉 Your outstanding fee has been removed. You can claim tickets again!').catch(() => {});
        return interaction.editReply(`✅ Removed **${money(removedAmount)}** in dues for <@${target.id}>.${roleNote}`);
      }
      if (interaction.commandName === 'chefstats') {
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        if (!isFeeAdmin(interaction.member)) return interaction.editReply('❌ Only admins can view chef stats.');
        const totals = lifetimeChefTotals();
        const ids = new Set([...Object.keys(totals), ...Object.entries(feeState.fees).filter(([, f]) => owes(f)).map(([id]) => id)]);
        const rows = [...ids].map(id => {
          const f = feeFor(id);
          return { id, owed: owes(f) ? Number(f.amount) : 0, pending: !!f?.pending, earned: totals[id]?.earned || 0, fee: totals[id]?.fee || 0 };
        }).filter(r => r.owed > 0 || r.earned > 0 || r.fee > 0).sort((a, b) => b.owed - a.owed || b.fee - a.fee);
        if (!rows.length) return interaction.editReply('No chef earnings or fees have been recorded yet.');

        const totalOwed = Math.round(rows.reduce((sum, r) => sum + r.owed, 0) * 100) / 100;
        const totalFees = Math.round(rows.reduce((sum, r) => sum + r.fee, 0) * 100) / 100;
        const owing = rows.filter(r => r.owed > 0).length;
        const header = `**Total owed right now: ${money(totalOwed)}** (${owing} chef${owing === 1 ? '' : 's'})\nLifetime fees from all chefs: **${money(totalFees)}**`;
        const lines = rows.map((r, i) =>
          `**${i + 1}.** <@${r.id}> — ${r.owed > 0 ? `🔴 owes **${money(r.owed)}**${r.pending ? ' ⏳ payment pending' : ''}` : `✅ owes **${money(0)}**`}\n> Lifetime: ${money(r.earned)} completed → ${money(r.fee)} in fees`);

        // Discord embeds hold ~4000 characters, so split long lists into pages.
        const pages = []; let current = '';
        for (const line of lines) {
          if ((current + line + '\n').length > 3500) { pages.push(current); current = ''; }
          current += line + '\n';
        }
        if (current) pages.push(current);
        const embeds = pages.map((page, i) => new EmbedBuilder().setColor(COLOR)
          .setTitle(i === 0 ? '📊 Chef Fees — All Chefs' : `📊 Chef Fees — page ${i + 1}`)
          .setDescription((i === 0 ? `${header}\n\n` : '') + page));
        await interaction.editReply({ embeds: [embeds[0]] });
        for (const embed of embeds.slice(1)) await interaction.followUp({ embeds: [embed], flags: MessageFlags.Ephemeral });
        return;
      }
      if (interaction.commandName === 'profit') {
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        if (!isFeeAdmin(interaction.member)) return interaction.editReply('❌ Only admins can view profit.');
        const totals = Object.values(lifetimeChefTotals());
        const totalEarned = Math.round(totals.reduce((sum, t) => sum + t.earned, 0) * 100) / 100;
        const totalFees = Math.round(totals.reduce((sum, t) => sum + t.fee, 0) * 100) / 100;
        const outstanding = Math.round(Object.values(feeState.fees).reduce((sum, f) => sum + (owes(f) ? Number(f.amount) : 0), 0) * 100) / 100;
        const weeks = Object.keys(feeState.earnings || {}).length;
        return interaction.editReply(`💰 **Profit — all chef fees**\nTotal fees (5% of completed orders, $5 min per week): **${money(totalFees)}**\nStill owed by chefs: **${money(outstanding)}**\nCompleted customer-paid orders: **${money(totalEarned)}** across **${weeks}** recorded week${weeks === 1 ? '' : 's'}`);
      }
      if (interaction.commandName === 'test') {
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        if (!isFeeAdmin(interaction.member)) return interaction.editReply('❌ Only administrators can run this test.');

        const targetUser = interaction.options.getUser('chef', true);
        const target = await interaction.guild.members.fetch(targetUser.id).catch(() => null);
        if (!target) return interaction.editReply('❌ That user is not a member of this server.');
        const hasChefRole = target.roles.cache.has(CHEF_ROLE_ID);
        const botMember = interaction.guild.members.me;
        const chefRole = interaction.guild.roles.cache.get(CHEF_ROLE_ID);
        const canRemoveChefRole = !!(
          botMember && chefRole &&
          botMember.permissions.has(PermissionFlagsBits.ManageRoles) &&
          chefRole.position < botMember.roles.highest.position
        );
        const auditChannel = await interaction.guild.channels.fetch(CLAIM_AUDIT_CHANNEL_ID).catch(() => null);
        if (!auditChannel?.isTextBased() || !auditChannel.send) {
          return interaction.editReply(`❌ I cannot access the detector audit channel <#${CLAIM_AUDIT_CHANNEL_ID}>. Check View Channel and Send Messages permissions.`);
        }

        const testText = `🧪 **FAST-CLAIM DETECTOR TEST — SIMULATION ONLY**\nTarget chef: <@${target.id}> (${target.id})\nSimulated claim speed: **1000 ms**\nConfigured trigger: **under ${FAST_CLAIM_THRESHOLD_MS} ms**\nDetector result: **Would flag this claim**\nChef role currently present: **${hasChefRole ? 'Yes' : 'No'}**\nBot can remove Chef role: **${canRemoveChefRole ? 'Yes' : 'No — check Manage Roles and role hierarchy'}**\n**No role was removed, no claims were changed, and no ticket was affected.**`;
        await auditChannel.send({ content: testText, allowedMentions: { users: [target.id] } });
        return interaction.editReply(`✅ Test completed for ${target}. The simulated 1-second claim was detected and the test report was posted in <#${CLAIM_AUDIT_CHANNEL_ID}>. **This was a dry run; their Chef role was not changed.**`);
      }
      if (interaction.commandName === 'history') {
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        const target = interaction.options.getUser('user', true);
        const count = Number(feeState.clientHistory[target.id] || 0);
        const progress = count >= 25
          ? '🏆 All customer reward milestones unlocked!'
          : count >= 10
            ? `🥉 10-order reward unlocked. **${25 - count}** more completed order(s) until the 25-order reward.`
            : `**${10 - count}** more completed order(s) until the first reward.`;
        const embed = new EmbedBuilder()
          .setColor(COLOR)
          .setTitle(`📜 Customer History — ${target.username}`)
          .setThumbnail(target.displayAvatarURL())
          .addFields(
            { name: '✅ Completed orders', value: `**${count}**`, inline: true },
            { name: '🎁 Reward progress', value: progress },
            { name: 'Rewards', value: '🥉 **10 orders:** 1 free order\n🥇 **25 orders:** 3 free orders' },
          )
          .setFooter({ text: 'Only customer-confirmed completed orders count.' });
        return interaction.editReply({ embeds: [embed] });
      }
      if (interaction.commandName === 'sendrewardemblem') {
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        if (!isFeeAdmin(interaction.member)) return interaction.editReply('❌ Only admins can post the rewards announcement.');
        const rewardChannelId = REWARD_CHANNEL_ID;
        const rewardChannel = await interaction.guild.channels.fetch(rewardChannelId).catch(() => null);
        if (!rewardChannel || !rewardChannel.isTextBased() || !rewardChannel.send) {
          return interaction.editReply(`❌ I couldn't access the rewards channel (<#${rewardChannelId}>). Check the channel ID and my View Channel / Send Messages permissions.`);
        }
        const embed = new EmbedBuilder()
          .setColor(COLOR)
          .setTitle('🏆 CUSTOMER REWARDS PROGRAM 🏆')
          .setDescription('Every completed order brings you closer to a reward! We appreciate your continued support.')
          .addFields(
            { name: '🥉 10 COMPLETED ORDERS', value: 'Unlock **1 FREE ORDER**!', inline: true },
            { name: '🥇 25 COMPLETED ORDERS', value: 'Unlock **3 FREE ORDERS**!', inline: true },
            { name: '📜 TRACK YOUR PROGRESS', value: 'Use **/history** and select your Discord account to view your completed orders and reward progress.' },
            { name: 'ℹ️ HOW IT COUNTS', value: 'Only orders completed and confirmed by the customer count toward your rewards. Rewards are issued manually by staff when claimed.' },
          )
          .setFooter({ text: 'Thank you for ordering with us!' })
          .setTimestamp();
        const rolePings = `<@&${TEN_ORDER_ROLE_ID}> <@&${TWENTY_FIVE_ORDER_ROLE_ID}>`;
        await rewardChannel.send({
          content: `@everyone ${rolePings}\n🎁 **Have a reward available? Open a ticket to claim it!**`,
          embeds: [embed],
          allowedMentions: { parse: ['everyone'], roles: [TEN_ORDER_ROLE_ID, TWENTY_FIVE_ORDER_ROLE_ID] },
        });

        // DM every current holder of either reward role whenever an admin runs this command.
        await interaction.guild.members.fetch().catch(() => {});
        let dmSent = 0;
        let dmFailed = 0;
        const dmTargets = new Map();
        for (const [, member] of interaction.guild.members.cache) {
          if (member.user.bot) continue;
          const hasTen = member.roles.cache.has(TEN_ORDER_ROLE_ID);
          const hasTwentyFive = member.roles.cache.has(TWENTY_FIVE_ORDER_ROLE_ID);
          if (!hasTen && !hasTwentyFive) continue;
          dmTargets.set(member.id, { member, hasTen, hasTwentyFive });
        }
        for (const { member, hasTen, hasTwentyFive } of dmTargets.values()) {
          const rewardLines = [];
          if (hasTen) rewardLines.push('🥉 **10 completed orders:** 1 free order');
          if (hasTwentyFive) rewardLines.push('🥇 **25 completed orders:** 3 free orders');
          const sent = await member.send(
            `🎉 **You have a customer reward available!**\n\n${rewardLines.join('\n')}\n\n**To claim:** Open a new ticket in the server and tell the team you are claiming your customer reward. Staff will verify your reward and help you redeem it.`
          ).then(() => true).catch(() => false);
          if (sent) dmSent++;
          else dmFailed++;
        }
        return interaction.editReply(`✅ Rewards announcement posted in <#${rewardChannelId}> and role holders were notified by DM.\n📨 DMs sent: **${dmSent}**\n⚠️ DMs failed/closed: **${dmFailed}**.`);
      }
      if (interaction.commandName === 'invites' || interaction.commandName === 'invite') {
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        const target = interaction.options.getUser('user') || interaction.user;
        const st = inviteStats(target.id);
        const embed = new EmbedBuilder()
          .setColor(COLOR)
          .setTitle(`📨 Invites — ${target.username}`)
          .setThumbnail(target.displayAvatarURL())
          .addFields(
            { name: '✅ Real invites', value: `**${st.valid}**`, inline: true },
            { name: '📥 Total joined', value: `${st.total}`, inline: true },
            { name: '🚪 Left', value: `${st.left}`, inline: true },
            { name: `🆕 Alts / new accounts (under ${ALT_ACCOUNT_AGE_DAYS} days)`, value: `${st.alts}`, inline: true },
            { name: '🤖 Bots', value: `${st.bots}`, inline: true },
          )
          .setFooter({ text: 'Counted since the invite tracker was switched on • only real invites count' });
        const g = inviteState.giveaway;
        if (g && !g.ended) {
          const board = inviteLeaderboard(g.startedAt);
          const idx = board.findIndex(e => e.id === target.id);
          let text;
          if (idx === -1) text = 'No real invites yet — share your link to get on the board!';
          else {
            text = `Rank **#${idx + 1}** with **${board[idx].valid}** real invite${board[idx].valid === 1 ? '' : 's'}`;
            text += idx === 0 ? ' · you\'re in the lead! 👑' : ` · **${board[idx - 1].valid - board[idx].valid + 1}** more to pass <@${board[idx - 1].id}>`;
          }
          embed.addFields({ name: '🎁 Giveaway', value: text });
        }
        if (isFeeAdmin(interaction.member) && st.flagged.length) {
          embed.addFields({ name: '🔎 Flagged accounts (admins only)', value: st.flagged.slice(0, 15).join('\n') + (st.flagged.length > 15 ? `\n…and ${st.flagged.length - 15} more` : '') });
        }
        return interaction.editReply({ embeds: [embed] });
      }
      if (interaction.commandName === 'giveaway') {
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        if (!isFeeAdmin(interaction.member)) return interaction.editReply('❌ Only admins can use this command.');
        const guild = interaction.guild;
        const running = inviteState.giveaway;
        if (running && !running.ended) return interaction.editReply(`A giveaway is already running in <#${running.channelId}>. Use \`/giveaway-end\` to finish it first.`);
        if (!(await cacheInvites(guild))) return interaction.editReply('⚠️ I can\'t read this server\'s invites. Give my bot role the **Manage Server** permission, then run this again.');
        const endsAt = parseGiveawayEnd(interaction.options.getString('ends'));
        if (!endsAt) return interaction.editReply('❌ Use the date format `YYYY-MM-DD` (a day in the future), or leave `ends` empty to end Wednesday next week.');
        let channel = interaction.options.getChannel('channel');
        if (!channel) {
          channel = await guild.channels.create({
            name: '🎁-giveaway', type: ChannelType.GuildText,
            topic: 'Invite people, climb the leaderboard, win free orders! Check your count with /invites',
            permissionOverwrites: [
              { id: guild.roles.everyone.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.ReadMessageHistory], deny: [PermissionFlagsBits.SendMessages] },
              { id: client.user.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks, PermissionFlagsBits.MentionEveryone] },
            ],
          }).catch(() => null);
          if (!channel) return interaction.editReply('⚠️ I couldn\'t create the channel. Give my bot role **Manage Channels**, or pass an existing one with the `channel` option.');
        }
        inviteState.giveaway = { guildId: guild.id, channelId: channel.id, startedAt: Date.now(), endsAt, ended: false };
        giveawayLast = '';
        const msg = await channel.send({
          content: `@everyone 🎁 **THE INVITE GIVEAWAY IS LIVE!** All you need to do is **invite** — the most invites wins. Top 3 take home FREE orders! 🏆\n⏰ Ends <t:${Math.floor(endsAt / 1000)}:F> (<t:${Math.floor(endsAt / 1000)}:R>)`,
          embeds: [await giveawayEmbed(guild)],
          allowedMentions: { parse: ['everyone'] },
        });
        inviteState.giveaway.messageId = msg.id;
        saveInviteState();
        await msg.pin().catch(() => {});
        return interaction.editReply(`✅ Giveaway is live in <#${channel.id}> and ends <t:${Math.floor(endsAt / 1000)}:F>. Invites are counted from now on.\nIf the @everyone ping didn't go through, give my bot role the **Mention Everyone** permission.`);
      }
      if (interaction.commandName === 'invitecheck') {
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        if (!isFeeAdmin(interaction.member)) return interaction.editReply('❌ Only admins can use this command.');
        const live = await interaction.guild.invites.fetch().catch(() => null);
        const real = Object.entries(inviteState.joins).filter(([, r]) => !r.bot);
        const missing = real.filter(([, r]) => !r.inviterId).sort((a, b) => b[1].joinedAt - a[1].joinedAt);
        const embed = new EmbedBuilder()
          .setColor(live ? COLOR : 0xed4245)
          .setTitle('🔎 Invite tracker check')
          .addFields(
            { name: 'Can I read invites?', value: live ? `✅ Yes (${live.size} active invite links)` : '❌ No — give my bot role the **Manage Server** permission.' },
            { name: 'Joins tracked', value: `${real.length}`, inline: true },
            { name: 'No inviter found', value: `${missing.length}`, inline: true },
          );
        if (missing.length) {
          embed.addFields({
            name: 'Latest joins with no inviter found',
            value: missing.slice(0, 10).map(([id, r]) => `<@${id}> — <t:${Math.floor(r.joinedAt / 1000)}:R>`).join('\n') + '\n\nCredit them with `/invitefix`.',
          });
        }
        embed.addFields({ name: 'Why a join can go untracked', value: [
          '• They joined through the vanity link, Server Discovery or something else that isn\'t an invite link',
          '• They joined while the bot was offline or restarting',
          '• Their invite was created while the bot was offline, then used up or deleted',
          `• Accounts under ${ALT_ACCOUNT_AGE_DAYS} days old show as alts, not real invites`,
          '• Someone who left and rejoined keeps their first inviter',
        ].join('\n') });
        return interaction.editReply({ embeds: [embed] });
      }
      if (interaction.commandName === 'invitefix') {
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        if (!isFeeAdmin(interaction.member)) return interaction.editReply('❌ Only admins can use this command.');
        const who = interaction.options.getUser('member');
        const inviter = interaction.options.getUser('inviter');
        if (who.id === inviter.id) return interaction.editReply('❌ Someone can\'t invite themselves.');
        if (inviter.bot) return interaction.editReply('❌ The inviter has to be a real member, not a bot.');
        const gm = await interaction.guild.members.fetch(who.id).catch(() => null);
        const rec = (inviteState.joins[who.id] ||= {
          tag: who.username, code: null, bot: who.bot, left: !gm,
          joinedAt: gm?.joinedTimestamp || Date.now(),
          alt: !who.bot && ((gm?.joinedTimestamp || Date.now()) - who.createdTimestamp) / 86400000 < ALT_ACCOUNT_AGE_DAYS,
        });
        rec.inviterId = inviter.id; rec.manual = true;
        saveInviteState();
        scheduleGiveawayRefresh();
        const g = inviteState.giveaway;
        const note = g && !g.ended && rec.joinedAt < g.startedAt ? '\nℹ️ They joined before the giveaway started, so this won\'t count toward it.' : '';
        const flag = rec.bot ? '\nℹ️ That account is a bot, so it shows under Bots, not real invites.' : rec.alt ? `\nℹ️ Their account is under ${ALT_ACCOUNT_AGE_DAYS} days old, so it counts as an alt, not a real invite.` : rec.left ? '\nℹ️ They\'re no longer in the server, so it shows under Left.' : '';
        return interaction.editReply(`✅ Credited <@${who.id}> to <@${inviter.id}>.${note}${flag}`);
      }
      if (interaction.commandName === 'giveaway-end') {
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        if (!isFeeAdmin(interaction.member)) return interaction.editReply('❌ Only admins can use this command.');
        const g = inviteState.giveaway;
        if (!g || g.ended) return interaction.editReply('No giveaway is running.');
        const winners = await endGiveaway(interaction.guild);
        return interaction.editReply(`✅ Giveaway ended.\n${winners}\nRemember to hand out the prizes.`);
      }
      if (interaction.commandName === 'cleardue') {
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        if (!isFeeAdmin(interaction.member)) return interaction.editReply('❌ Only admins can use this command.');
        const guild = interaction.guild;
        const target = interaction.options.getUser('chef');
        const isOpen = f => f && (f.status === 'due' || Number(f.amount) > 0);
        const ids = target ? [target.id] : Object.entries(feeState.fees).filter(([, f]) => isOpen(f)).map(([id]) => id);
        let cleared = 0, forgiven = 0;
        const staleDms = [], clearedIds = [];
        for (const id of ids) {
          const f = feeFor(id);
          if (!isOpen(f)) continue;
          forgiven += Number(f.amount) || 0;
          staleDms.push(...(f.pending?.dms || []));
          delete f.pending;
          // amount 0 + billed kept, so a later /feetime won't bill the same orders again
          Object.assign(f, { status: 'waived', amount: 0, waivedAt: new Date().toISOString(), waivedBy: interaction.user.id });
          clearedIds.push(id);
          cleared++;
        }
        saveFeeState();

        // Take the fee role off everyone it applies to.
        const fetched = await guild.members.fetch({ time: 60_000 }).then(() => true).catch(() => false);
        const role = guild.roles.cache.get(DUE_ROLE_ID) || await guild.roles.fetch(DUE_ROLE_ID).catch(() => null);
        const candidates = new Map();
        if (target) {
          const m = await guild.members.fetch(target.id).catch(() => null);
          if (m) candidates.set(m.id, m);
        } else {
          for (const m of role?.members.values() || []) candidates.set(m.id, m);
          // Also check everyone on record one by one, in case the member list was incomplete.
          for (const id of Object.keys(feeState.fees)) {
            if (candidates.has(id)) continue;
            const m = guild.members.cache.get(id) || await guild.members.fetch(id).catch(() => null);
            if (m) candidates.set(id, m);
          }
        }
        const holders = [...candidates.values()].filter(m => m.roles.cache.has(DUE_ROLE_ID));
        let removed = 0, failed = 0;
        for (const m of holders) {
          const ok = await m.roles.remove(DUE_ROLE_ID, `Fee cleared by ${interaction.user.tag}`).then(() => true).catch(() => false);
          if (ok) removed++; else failed++;
        }

        // Update any "confirm this payment" DMs that are now pointless, and let the chefs know.
        for (const d of staleDms) {
          try {
            const dm = await (await client.users.fetch(d.userId)).createDM();
            await (await dm.messages.fetch(d.messageId)).edit({ content: `ℹ️ This fee was cleared by <@${interaction.user.id}>. No confirmation needed.`, components: [] });
          } catch {}
        }
        for (const id of clearedIds) {
          const u = await client.users.fetch(id).catch(() => null);
          await u?.send('🎉 Your outstanding fee has been cleared and your fee role removed. You can claim tickets again!').catch(() => {});
        }
        if (!cleared && !holders.length) return interaction.editReply('Nobody had a fee due or the fee role.');
        return interaction.editReply(`🎉 Cleared **${cleared}** fee(s) (**${money(forgiven)}** forgiven).\nFee role removed from **${removed}** member(s).${failed ? `\n⚠️ Couldn't remove it from **${failed}** — move my bot role above the fee role and give me Manage Roles.` : ''}${!fetched && !target ? '\nℹ️ I couldn\'t load the full member list, so someone with the role who isn\'t on record may still have it.' : ''}`);
      }
      if (interaction.commandName === 'roledue') {
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        if (!isFeeAdmin(interaction.member)) return interaction.editReply('❌ Only admins can use this command.');
        const owing = Object.entries(feeState.fees).filter(([, f]) => owes(f)).map(([id]) => id);
        if (!owing.length) return interaction.editReply('Nobody currently owes a fee.');
        let given = 0, already = 0, failed = 0, missing = 0;
        for (const id of owing) {
          const m = await interaction.guild.members.fetch(id).catch(() => null);
          if (!m) { missing++; continue; }
          if (m.roles.cache.has(DUE_ROLE_ID)) { already++; continue; }
          const ok = await m.roles.add(DUE_ROLE_ID, 'Fee due').then(() => true).catch(() => false);
          if (ok) given++; else failed++;
        }
        return interaction.editReply(`🏷️ **${owing.length}** chef(s) owe a fee.\nGiven the fee role: **${given}**\nAlready had it: **${already}**${missing ? `\nNo longer in the server: **${missing}**` : ''}${failed ? `\n⚠️ Couldn't give the role to **${failed}** — move my bot role above the fee role and give me Manage Roles.` : ''}`);
      }
      if (interaction.commandName === 'feepanel') {
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        if (!isFeeAdmin(interaction.member)) return interaction.editReply('❌ Only admins can post the fee panel.');
        if (!availableNetworks().length) return interaction.editReply('⚠️ No wallet addresses are set yet. Fill in the NETWORKS list at the top of index.js first.');
        await interaction.channel.send(feePanelPayload());
        return interaction.editReply('✅ Fee panel posted in this channel.');
      }
      if (interaction.commandName === 'feetime') {
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        if (!isFeeAdmin(interaction.member)) return interaction.editReply('❌ Only admins can run /feetime.');
        const week = weekFromOption(interaction.options.getString('week') || 'this');
        const totals = feeState.earnings[week] || {};
        // Every member with the Chef role (zero orders still owes the $5 minimum),
        // plus anyone with earnings this week or still carrying an unpaid balance.
        await interaction.guild.members.fetch().catch(() => {});
        const chefRoleMembers = [...(interaction.guild.roles.cache.get(CHEF_ROLE_ID)?.members.values() || [])]
          .filter(m => !m.user.bot).map(m => m.id);
        const ids = new Set([
          ...chefRoleMembers,
          ...Object.entries(totals).filter(([, t]) => t > 0).map(([id]) => id),
          ...Object.entries(feeState.fees).filter(([, f]) => f.status === 'due').map(([id]) => id),
        ]);
        if (!ids.size) return interaction.editReply(`No completed chef orders have been recorded for the week starting ${week}, and nobody has an unpaid balance.`);
        let updated = 0, roleFailed = 0, dmFailed = 0;
        for (const chefId of ids) {
          const total = Number(totals[chefId] || 0);
          const prev = feeFor(chefId);
          // billed[week] remembers what has already been charged for a week, so running
          // /feetime twice never double-charges and new orders only add the difference.
          const billed = { ...(prev?.billed || (prev?.week ? { [prev.week]: prev.amount } : {})) };
          let amount = prev?.status === 'due' ? Number(prev.amount) : 0;
          const weekFee = weeklyFee(total);
          const delta = Math.round((weekFee - (billed[week] || 0)) * 100) / 100;
          if (delta > 0) { amount = Math.round((amount + delta) * 100) / 100; billed[week] = weekFee; }
          if (amount <= 0) continue;
          feeState.fees[chefId] = {
            ...(prev || {}), amount, status: 'due', week, billed,
            customerPaidTotal: total, updatedAt: new Date().toISOString(), setBy: interaction.user.id,
          };
          const chef = await interaction.guild.members.fetch(chefId).catch(() => null);
          if (chef) {
            const ok = await chef.roles.add(DUE_ROLE_ID).then(() => true).catch(() => false);
            if (!ok) roleFailed++;
            const sent = await chef.send(`Your fee is due: **${money(amount)}** (5% of completed customer-paid orders after discounts, $5 minimum per week). Go to <#${FEE_DESTINATION_CHANNEL_ID}> and press **Pay Now**. You keep the fee role until your payment is confirmed.`).then(() => true).catch(() => false);
            if (!sent) dmFailed++;
          } else roleFailed++;
          updated++;
        }
        saveFeeState();
        const warn = (roleFailed ? `\n⚠️ Could not give the fee role to **${roleFailed}** chef(s) — move my bot role above the fee role and give me Manage Roles.` : '') + (dmFailed ? `\nℹ️ **${dmFailed}** chef(s) have DMs closed.` : '');
        const announcementChannel = await interaction.guild.channels.fetch(FEE_ANNOUNCEMENT_CHANNEL_ID).catch(() => null);
        if (!announcementChannel?.isTextBased()) {
          return interaction.editReply(`✅ Billed **${updated}** chef(s), but I could not find announcement channel <#${FEE_ANNOUNCEMENT_CHANNEL_ID}>.${warn}`);
        }
        const destinationUrl = `https://discord.com/channels/${interaction.guildId}/${FEE_DESTINATION_CHANNEL_ID}`;
        const announcement = new EmbedBuilder()
          .setColor(COLOR)
          .setTitle('📣 Weekly Chef Fees Are Due')
          .setDescription('Fees have been calculated. Head to the fee channel and press **Pay Now**. The fee role stays on until your payment is confirmed.')
          .setTimestamp();
        const row = new ActionRowBuilder().addComponents(
          new ButtonBuilder().setLabel('Go to Fee Information').setStyle(ButtonStyle.Link).setURL(destinationUrl).setEmoji('➡️')
        );
        await announcementChannel.send({ embeds: [announcement], components: [row] });
        return interaction.editReply(`✅ Billed **${updated}** chef(s): fee role applied, DMs sent, and the announcement posted in <#${FEE_ANNOUNCEMENT_CHANNEL_ID}>.${warn}`);
      }
      if (interaction.commandName === 'embed') {
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        if (!isFeeAdmin(interaction.member)) return interaction.editReply('❌ Only admins can use this command.');
        // Slash command inputs are one line, so type \n where you want a line break.
        const text = interaction.options.getString('message').replace(/\\n/g, '\n');
        const title = interaction.options.getString('title');
        const target = interaction.options.getChannel('channel') || interaction.channel;
        const embed = new EmbedBuilder().setColor(COLOR).setDescription(text);
        if (title) embed.setTitle(title);
        const sent = await target.send({ embeds: [embed] }).then(() => true).catch(() => false);
        return interaction.editReply(sent ? `✅ Embed posted in ${target}.` : `❌ I couldn't post in ${target}. Check that I can view and send messages there.`);
      }
      if (interaction.commandName === 'active') return setStatus(interaction, true);
      if (interaction.commandName === 'inactive') return setStatus(interaction, false);

      if (interaction.commandName === 'discount') {
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });

        if (interaction.channelId !== DISCOUNT_CHANNEL_ID) {
          return interaction.editReply(`❌ Use this command in <#${DISCOUNT_CHANNEL_ID}>.`);
        }
        if (!isStaff(interaction.member, interaction.guild)) {
          return interaction.editReply('❌ Only chefs and admins can change the active discount.');
        }

        const percent = interaction.options.getNumber('percent');
        activeDiscounts[interaction.guild.id] = percent;
        saveDiscountState();

        const { updated, skipped } = await updateOpenTicketsForDiscount(interaction.guild, percent);
        const status = `Discounts are fixed: **Direct ${DIRECT_DISCOUNT_PERCENT}%** and **UE ${UE_DISCOUNT_PERCENT}%** apply to all tickets. Existing open tickets were refreshed where an order total was available.`;

        return interaction.editReply(
          `✅ ${status}\n\nUpdated existing tickets: **${updated}**\nSkipped (no readable order total): **${skipped}**`
        );
      }
    }

    // ----- select menus -----
    if (interaction.isStringSelectMenu()) {
      const id = interaction.customId;

      // Fee payment: network chosen -> show address
      if (id === 'fee_net') {
        const fee = feeFor(interaction.user.id);
        const net = availableNetworks().find(n => n.key === interaction.values[0]);
        if (!owes(fee)) return interaction.update({ content: '✅ You have no outstanding fee.', embeds: [], components: [] });
        if (!net) return interaction.update({ content: '⚠️ That network is unavailable. Press **Pay Now** again.', embeds: [], components: [] });
        const embed = new EmbedBuilder()
          .setColor(COLOR)
          .setTitle(`💳 Pay with ${net.label}`)
          .addFields(
            { name: 'Amount Due', value: `**${money(fee.amount)}** (USD value — send the equivalent in ${net.label.split(' (')[0]} at the time you send)` },
            { name: 'Network', value: net.network },
            { name: 'Wallet Address', value: `\`\`\`${net.address}\`\`\`` },
          )
          .setFooter({ text: 'Send on this network only. Wrong-network transfers can\'t be recovered. Press "I\'ve Paid" after sending.' });
        const row = new ActionRowBuilder().addComponents(
          new ButtonBuilder().setCustomId(`fee_paid:${net.key}`).setLabel('I\'ve Paid').setEmoji('✅').setStyle(ButtonStyle.Success));
        return interaction.update({ content: '', embeds: [embed], components: [row] });
      }

      // Step 1: Delivery / Pick Up -> ask Direct or UE
      if (id === 'order_method') {
        const method = interaction.values[0];
        const row = new ActionRowBuilder().addComponents(
          new ButtonBuilder().setCustomId(`svc:direct:${method}`).setLabel('Direct').setEmoji('🏪').setStyle(ButtonStyle.Primary),
          new ButtonBuilder().setCustomId(`svc:ue:${method}`).setLabel('UE (Uber Eats)').setEmoji('🟢').setStyle(ButtonStyle.Success),
        );
        await interaction.reply({
          content: `**${methodLabel(method)}** selected. Would you like to order **Direct** or through **UE**?`,
          components: [row], flags: MessageFlags.Ephemeral,
        });
        interaction.message.edit(panelPayload(interaction.guildId)).catch(() => {}); // reset dropdown
        return;
      }

      // Step 3 (Direct): category chosen -> show restaurants
      if (id.startsWith('cat:')) {
        const method = id.split(':')[1];
        const catIdx = Number(interaction.values[0]);
        const cat = MENU[catIdx];
        const options = cat.items
          .map((it, i) => ({ it, i }))
          .filter(({ it }) => !(it.pickupOnly && method === 'delivery'))
          .map(({ it, i }) => ({ label: it.n + (it.pickupOnly ? ' (Pickup)' : ''), value: String(i) }));
        if (!options.length) {
          return interaction.reply({ content: '❌ Nothing in this category is available for that order type.', flags: MessageFlags.Ephemeral });
        }
        const menu = new StringSelectMenuBuilder()
          .setCustomId(`rest:${method}:${catIdx}`)
          .setPlaceholder(`Choose a ${cat.cat.toLowerCase()} spot`)
          .addOptions(options);
        return interaction.update({
          content: `${cat.emoji} **${cat.cat}** — where would you like to order from?`,
          components: [new ActionRowBuilder().addComponents(menu)],
        });
      }

      // Step 4 (Direct): restaurant chosen -> open form
      if (id.startsWith('rest:')) {
        const [, method, catIdx] = id.split(':');
        const restIdx = interaction.values[0];
        const modal = new ModalBuilder()
          .setCustomId(`direct_form:${method}:${catIdx}:${restIdx}`)
          .setTitle(`${MENU[catIdx].items[restIdx].n} — ${methodLabel(method)}`.slice(0, 45))
          .addComponents(
            textField('address', 'Address'),
            textField('citystatezip', 'City, State, ZIP Code', 100),
            textField('phone', 'Phone Number', 30),
            textField('email', 'Email Address', 100),
            textField('total', 'Order Total', 30),
          );
        return interaction.showModal(modal);
      }
    }

    // ----- buttons -----
    if (interaction.isButton()) {
      const id = interaction.customId;

      // "Keep Ticket Open" on the inactivity reminder counts as activity
      if (id === 'keep_open') {
        const st = feeState.inactivity[interaction.channel.id] ||= {};
        st.keptAt = Date.now();
        delete st.reminderMsgId; delete st.reminderAt; delete st.closeFailed;
        saveFeeState();
        return interaction.update({ content: `✅ <@${interaction.user.id}> kept this ticket open.`, components: [] });
      }

      // Customer confirms their order was received -> now it counts toward the chef's stats
      if (id.startsWith('confirm_order:')) {
        const chefId = id.split(':')[1];
        const channel = interaction.channel;
        if (interaction.user.id !== ownerOf(channel) && !isFeeAdmin(interaction.member)) {
          return interaction.reply({ content: '❌ Only the person who opened this ticket can confirm the order.', flags: MessageFlags.Ephemeral });
        }
        if (feeState.completedTickets[channel.id]) {
          return interaction.update({ content: '✅ This order was already confirmed.', components: [] });
        }
        await interaction.deferUpdate();
        const recorded = await recordCompletedChefOrder(channel, chefId);
        if (recorded == null) {
          return interaction.followUp({ content: '⚠️ I couldn\'t read the order total on this ticket, so I couldn\'t count it. Please ask an admin for help.', flags: MessageFlags.Ephemeral });
        }
        delete feeState.pendingConfirms[channel.id];
        saveFeeState();
        await recordClientOrderHistory(channel);
        return interaction.editReply({ content: `✅ Order confirmed by <@${interaction.user.id}> — thank you! It has been counted toward <@${chefId}>'s stats and your customer history.`, components: [] });
      }

      // Fee payment: Pay Now
      if (id === 'fee_pay') {
        const fee = feeFor(interaction.user.id);
        if (!owes(fee)) return interaction.reply({ content: '✅ You have no outstanding fee.', flags: MessageFlags.Ephemeral });
        if (fee.pending) return interaction.reply({ content: '⏳ Your payment is already submitted and waiting to be confirmed.', flags: MessageFlags.Ephemeral });
        const nets = availableNetworks();
        if (!nets.length) return interaction.reply({ content: '⚠️ Payment addresses aren\'t set up yet. Please contact an admin.', flags: MessageFlags.Ephemeral });
        const menu = new StringSelectMenuBuilder()
          .setCustomId('fee_net')
          .setPlaceholder('Choose a network')
          .addOptions(nets.map(n => ({ label: n.label, value: n.key, description: n.network.slice(0, 100) })));
        return interaction.reply({
          content: `💳 You owe **${money(fee.amount)}**. Choose the network you want to pay on.`,
          components: [new ActionRowBuilder().addComponents(menu)], flags: MessageFlags.Ephemeral,
        });
      }

      // Fee payment: "I've Paid" -> ask for the transaction ID
      if (id.startsWith('fee_paid:')) {
        const fee = feeFor(interaction.user.id);
        if (!owes(fee)) return interaction.reply({ content: '✅ You have no outstanding fee.', flags: MessageFlags.Ephemeral });
        if (fee.pending) return interaction.reply({ content: '⏳ Your payment is already submitted and waiting to be confirmed.', flags: MessageFlags.Ephemeral });
        const modal = new ModalBuilder()
          .setCustomId(`fee_paid_form:${id.split(':')[1]}`)
          .setTitle('Confirm Your Payment')
          .addComponents(textField('txid', 'Transaction ID / Hash', 200));
        return interaction.showModal(modal);
      }

      // Fee payment: reviewer presses Confirm / Not Received in their DMs
      if (id.startsWith('fee_confirm:') || id.startsWith('fee_reject:')) {
        const [action, guildId, chefId] = id.split(':');
        const guild = client.guilds.cache.get(guildId) || await client.guilds.fetch(guildId).catch(() => null);
        const reviewer = guild && await guild.members.fetch(interaction.user.id).catch(() => null);
        if (!reviewer?.roles.cache.has(FEE_CONFIRM_ROLE_ID)) {
          return interaction.reply({ content: '❌ You are not allowed to confirm fee payments.', flags: MessageFlags.Ephemeral });
        }
        if (!feeFor(chefId)?.pending) {
          return interaction.update({ content: 'ℹ️ This payment was already handled.', components: [] });
        }
        await interaction.deferUpdate();
        await resolveFeePayment(guild, chefId, action === 'fee_confirm', interaction.user);
        return;
      }

      // Step 2: Direct or UE
      if (id.startsWith('svc:')) {
        const [, service, method] = id.split(':');

        if (service === 'ue') {
          // UE keeps the original form
          const modal = new ModalBuilder()
            .setCustomId(`order_form_${method}`)
            .setTitle(`UE ${methodLabel(method)} Order`);
          if (method === 'delivery') {
            modal.addComponents(
              textField('address', 'Delivery Address (+ city, state, ZIP)', 500),
              textField('placegroup', 'Food Place + Group Order Link', 500),
              textField('phone', 'Phone Number', 30),
              textField('email', 'Email Address', 100),
              textField('total', 'Order Total', 30),
            );
          } else {
            modal.addComponents(
              textField('citystatezip', 'City, State, ZIP Code', 100),
              textField('group', 'Group Order Link', 500),
              textField('phone', 'Phone Number', 30),
              textField('email', 'Email Address', 100),
              textField('total', 'Order Total', 30),
            );
          }
          return interaction.showModal(modal);
        }

        // Direct -> pick a category
        const menu = new StringSelectMenuBuilder()
          .setCustomId(`cat:${method}`)
          .setPlaceholder('What are you craving?')
          .addOptions(MENU.map((c, i) => ({ label: c.cat, value: String(i), emoji: c.emoji })));
        return interaction.update({
          content: '**Direct order** — what are you craving?',
          components: [new ActionRowBuilder().addComponents(menu)],
        });
      }

      // Store status alerts toggle
      if (id === 'status_alerts') {
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        const role = await getAlertRole(interaction.guild);
        if (interaction.member.roles.cache.has(role.id)) {
          await interaction.member.roles.remove(role);
          return interaction.editReply('🔕 You will no longer get store status alerts.');
        }
        await interaction.member.roles.add(role);
        return interaction.editReply('🔔 You\'re subscribed! You\'ll be pinged when the store status changes. Press the button again to unsubscribe.');
      }

      // Ticket buttons
      if (id.startsWith('t_')) {
        const { guild, channel, member, message } = interaction;
        if (!isStaff(member, guild)) {
          return interaction.reply({ content: '❌ Only the Chef role can use these buttons.', flags: MessageFlags.Ephemeral });
        }
        const isAdmin = member.permissions.has(PermissionFlagsBits.Administrator);
        const claimer = getClaimer(message);

        if (id === 't_claim') {
          // Acknowledge immediately before any message-fetch or permission API calls.
          await interaction.deferUpdate();
          if (member.roles.cache.has(DUE_ROLE_ID)) {
            return interaction.followUp({ content: `❌ You can't claim tickets while you have an unpaid fee. Pay it in <#${FEE_DESTINATION_CHANNEL_ID}> first.`, flags: MessageFlags.Ephemeral });
          }
          if (claimer) return interaction.followUp({ content: `❌ Already claimed by <@${claimer}>.`, flags: MessageFlags.Ephemeral });

          // Enforce a maximum of three currently claimed tickets per chef.
          const claimedCategory = getCat(guild, CAT_CLAIMED);
          if (!claimedCategory) return interaction.followUp({ content: '❌ The Claimed category is missing. Ask an admin to run /setup.', flags: MessageFlags.Ephemeral });
          let activeClaims = 0;
          for (const ticket of guild.channels.cache.filter(ch => ch.type === ChannelType.GuildText && ch.parentId === claimedCategory.id).values()) {
            if (ticket.id === channel.id) continue;
            if (await findClaimer(ticket) === member.id) activeClaims++;
          }
          if (activeClaims >= MAX_ACTIVE_CLAIMS_PER_CHEF) {
            return interaction.followUp({ content: `⛔ You already have **${activeClaims} active claimed tickets**. The maximum is **${MAX_ACTIVE_CLAIMS_PER_CHEF}**. Complete or unclaim one before taking another.`, flags: MessageFlags.Ephemeral });
          }

          // Detect implausibly fast claiming after the customer's photo arrives.
          const photoAt = Number(feeState.photoReceivedAt?.[channel.id] || 0);
          const claimElapsedMs = photoAt ? Date.now() - photoAt : null;
          if (!isAdmin && claimElapsedMs !== null && claimElapsedMs >= 0 && claimElapsedMs < FAST_CLAIM_THRESHOLD_MS) {
            const chefRole = guild.roles.cache.get(CHEF_ROLE_ID);
            const removed = chefRole && member.roles.cache.has(CHEF_ROLE_ID)
              ? await member.roles.remove(chefRole, `Automatic fast-claim detector: claimed ${claimElapsedMs}ms after photo upload`).then(() => true).catch(err => { console.error('Could not remove chef role:', err); return false; })
              : false;

            // Revoke any explicit access from this chef and return their other open claims to Unclaimed.
            for (const ticket of guild.channels.cache.filter(ch => ch.type === ChannelType.GuildText && ch.parentId === claimedCategory.id).values()) {
              const first = await ticket.messages.fetch({ limit: 10, after: '0' }).catch(() => null);
              const orderMsg = first?.find(msg => msg.author.id === client.user.id && msg.embeds[0]?.fields?.some(field => field.name === 'Claimed By'));
              if (!orderMsg || getClaimer(orderMsg) !== member.id) continue;
              await unlockFromClaimer(ticket, member.id).catch(() => {});
              await ticket.setParent(getCat(guild, CAT_UNCLAIMED)?.id, { lockPermissions: false }).catch(() => {});
              await orderMsg.edit({ embeds: [setClaimField(orderMsg, null)], components: [ticketButtons('unclaimed')] }).catch(() => {});
              await ticket.send(`⚠️ <@${member.id}>'s claim was reset after the automatic fast-claim detector was triggered.`).catch(() => {});
            }

            const auditChannel = await guild.channels.fetch(CLAIM_AUDIT_CHANNEL_ID).catch(() => null);
            const elapsedText = `${claimElapsedMs} ms`;
            const auditText = `🚨 **Automatic fast-claim detection**\nChef: <@${member.id}> (${member.id})\nTicket: <#${channel.id}>\nClaim speed: **${elapsedText}** after customer photo upload\nThreshold: **under ${FAST_CLAIM_THRESHOLD_MS} ms**\nChef role removed: **${removed ? 'Yes' : 'No — check bot permissions/role hierarchy'}**\nReason: Claim speed was below the configured human-review threshold. This can be a false positive; review the ticket and audit log.`;
            if (auditChannel?.isTextBased()) await auditChannel.send({ content: auditText, allowedMentions: { users: [member.id] } }).catch(console.error);
            return interaction.followUp({ content: `🚨 Your claim was flagged because it happened ${elapsedText} after the photo upload. Your Chef role ${removed ? 'has been removed' : 'could not be removed; an administrator has been alerted'}.`, flags: MessageFlags.Ephemeral });
          }

          // Lock the ticket: only the claimer and the customer can type; everyone else is read-only.
          await lockToClaimer(channel, member.id);
          await channel.setParent(getCat(guild, CAT_CLAIMED).id, { lockPermissions: false });
          await message.edit({ embeds: [setClaimField(message, member.id)], components: [ticketButtons('claimed')] });
          return channel.send(`🙋 <@${member.id}> has claimed this ticket.`);
        }

        if (id === 't_unclaim') {
          await interaction.deferUpdate();
          if (claimer && claimer !== member.id && !isAdmin) {
            return interaction.followUp({ content: `❌ Only <@${claimer}> can unclaim this ticket.`, flags: MessageFlags.Ephemeral });
          }
          // Give the ticket back to all chefs
          await unlockFromClaimer(channel, claimer);
          await channel.setParent(getCat(guild, CAT_UNCLAIMED).id, { lockPermissions: false });
          await message.edit({ embeds: [setClaimField(message, null)], components: [ticketButtons('unclaimed')] });
          return channel.send(`↩️ <@${member.id}> unclaimed this ticket.`);
        }

        if (id === 't_complete') {
          await interaction.deferUpdate();
          if (claimer && claimer !== member.id && !isAdmin) {
            return interaction.followUp({ content: `❌ Only <@${claimer}> can complete this ticket.`, flags: MessageFlags.Ephemeral });
          }
          await channel.setParent(getCat(guild, CAT_COMPLETED).id, { lockPermissions: false });
          const owner = ownerOf(channel);
          await message.edit({ components: [ticketButtons('completed')] });
          // The customer has to confirm before the order is counted toward the chef's stats.
          if (claimer && owner) return askCustomerToConfirm(channel, claimer, owner);
          if (claimer) { // no customer on record to ask, so count it now
            const recorded = await recordCompletedChefOrder(channel, claimer);
            if (recorded == null && !feeState.completedTickets[channel.id]) await channel.send('⚠️ I couldn\'t read the order total for this ticket, so it was NOT counted toward the chef\'s stats.').catch(() => {});
          }
          return channel.send('✅ Order completed!');
        }

        if (id === 't_transcript') {
          await interaction.deferReply({ flags: MessageFlags.Ephemeral });
          const ok = await saveTranscript(channel, member.id);
          return interaction.editReply(ok ? '📄 Transcript saved to the transcripts channel.' : '⚠️ I can\'t find the transcripts channel. Check the channel ID at the top of index.js and make sure the bot can see it.');
        }

        if (id === 't_delete') {
          await interaction.reply({ content: '🗑️ Saving transcript and deleting this ticket in 5 seconds...' });
          await saveTranscript(channel, member.id).catch(console.error);
          setTimeout(() => channel.delete('Ticket deleted').catch(console.error), 5000);
          return;
        }
      }
    }

    // ----- modal submits -----
    if (interaction.isModalSubmit()) {
      const id = interaction.customId;
      const get = f => (interaction.fields.fields.has(f) ? interaction.fields.getTextInputValue(f) : null);

      // Fee payment submitted -> DM the confirmers
      if (id.startsWith('fee_paid_form:')) {
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        const net = availableNetworks().find(n => n.key === id.split(':')[1]);
        const fee = feeFor(interaction.user.id);
        if (!net) return interaction.editReply('⚠️ That network is unavailable. Press **Pay Now** again.');
        if (!owes(fee)) return interaction.editReply('✅ You have no outstanding fee.');
        if (fee.pending) return interaction.editReply('⏳ Your payment is already submitted and waiting to be confirmed.');
        const txid = interaction.fields.getTextInputValue('txid').trim();
        // Save first so a double-click can't submit twice.
        fee.pending = { network: net.label, txid, amount: Number(fee.amount), submittedAt: new Date().toISOString(), dms: [] };
        saveFeeState();

        const guild = interaction.guild;
        await guild.members.fetch().catch(() => {});
        const reviewers = [...(guild.roles.cache.get(FEE_CONFIRM_ROLE_ID)?.members.values() || [])].filter(m => !m.user.bot);
        const embed = new EmbedBuilder()
          .setColor(COLOR)
          .setTitle('💳 Fee Payment — Confirm Receipt')
          .addFields(
            { name: 'Chef', value: `<@${interaction.user.id}> (${interaction.user.tag})` },
            { name: 'Amount Due', value: money(fee.pending.amount), inline: true },
            { name: 'Network', value: net.label, inline: true },
            { name: 'Sent To', value: `\`${net.address}\`` },
            { name: 'Transaction ID', value: `\`\`\`${txid.slice(0, 900)}\`\`\`` },
          )
          .setTimestamp();
        const row = new ActionRowBuilder().addComponents(
          new ButtonBuilder().setCustomId(`fee_confirm:${guild.id}:${interaction.user.id}`).setLabel('Confirm Received').setEmoji('✅').setStyle(ButtonStyle.Success),
          new ButtonBuilder().setCustomId(`fee_reject:${guild.id}:${interaction.user.id}`).setLabel('Not Received').setEmoji('❌').setStyle(ButtonStyle.Danger),
        );
        for (const m of reviewers) {
          const sent = await m.send({ embeds: [embed], components: [row] }).catch(() => null);
          if (sent) fee.pending.dms.push({ userId: m.id, messageId: sent.id });
        }
        if (!fee.pending.dms.length) {
          delete fee.pending;
          saveFeeState();
          return interaction.editReply('⚠️ I couldn\'t reach anyone to confirm your payment. Please contact an admin and try again.');
        }
        saveFeeState();
        return interaction.editReply('✅ Payment submitted! You\'ll get a DM once it\'s confirmed, and your fee role will be removed then.');
      }

      // UE order (original form)
      if (id.startsWith('order_form_')) {
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        const method = id.replace('order_form_', '');
        const address = get('address');
        const placeGroup = get('placegroup') || get('group');
        const cityStateZip = get('citystatezip');
        const phoneNumber = (get('phone') || '').trim();
        const email = (get('email') || '').trim();
        const phoneDigits = phoneNumber.replace(/\D/g, '');
        if (phoneDigits.length < 7 || phoneDigits.length > 15) return interaction.editReply('❌ Please enter a valid phone number (7–15 digits) and fill out the form again.');
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return interaction.editReply('❌ Please enter a valid email address and fill out the form again.');
        return createTicket(interaction, method, '🟢 UE (Uber Eats)', [
          ...(address ? [{ name: 'Delivery Address', value: address }] : []),
          ...(cityStateZip ? [{ name: 'City, State, ZIP', value: cityStateZip }] : []),
          ...(placeGroup ? [{ name: 'Food Place + Group Order Link', value: placeGroup }] : []),
          { name: 'Phone Number', value: phoneNumber, inline: true },
          { name: 'Email Address', value: email, inline: true },
          { name: 'Order Total', value: get('total'), inline: true },
        ]);
      }

      // Direct order
      if (id.startsWith('direct_form:')) {
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        const [, method, catIdx, restIdx] = id.split(':');
        const restaurant = MENU[catIdx].items[restIdx].n;
        const phoneNumber = (get('phone') || '').trim();
        const email = (get('email') || '').trim();
        const phoneDigits = phoneNumber.replace(/\D/g, '');
        if (phoneDigits.length < 7 || phoneDigits.length > 15) return interaction.editReply('❌ Please enter a valid phone number (7–15 digits) and fill out the form again.');
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return interaction.editReply('❌ Please enter a valid email address and fill out the form again.');
        return createTicket(interaction, method, '🏪 Direct', [
          { name: 'Restaurant', value: `${MENU[catIdx].emoji} ${restaurant}` },
          { name: 'Address', value: get('address') },
          { name: 'City, State, ZIP', value: get('citystatezip') },
          { name: 'Phone Number', value: phoneNumber, inline: true },
          { name: 'Email Address', value: email, inline: true },
          { name: 'Order Total', value: get('total'), inline: true },
        ]);
      }
    }
  } catch (err) {
    console.error(err);
    const msg = { content: '⚠️ Something went wrong. Check the bot\'s permissions and try again.', flags: MessageFlags.Ephemeral };
    if (interaction.deferred || interaction.replied) interaction.followUp(msg).catch(() => {});
    else interaction.reply(msg).catch(() => {});
  }
});

client.login(process.env.TOKEN);
