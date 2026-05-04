/**
 * Send test push notification to all users with registered push tokens
 * Usage: node src/scripts/send-test-notification.js
 */
require('dotenv').config({ path: require('path').join(__dirname, '../../.env') });
const mongoose = require('mongoose');
const config = require('../config');
const fcmService = require('../services/fcm.service');

async function main() {
  await mongoose.connect(config.mongodb.uri);
  const User = require('../models/user.model');

  // Find all users with push tokens
  const users = await User.find(
    { 'deviceInfo.fcmToken': { $exists: true, $ne: null, $ne: '' } },
    { name: 1, mobile: 1, 'deviceInfo.fcmToken': 1, role: 1 }
  ).lean();

  console.log('Users with push tokens:', users.length);
  users.forEach(u => {
    const token = u.deviceInfo?.fcmToken || '';
    console.log('  -', u.name || u.mobile, '(' + (u.role || 'customer') + '):', token.substring(0, 30) + '...');
  });

  if (users.length === 0) {
    console.log('No users have registered push tokens yet.');
    console.log('Open the app on your device first, then try again.');
    process.exit(0);
  }

  // Send push notification via Firebase FCM
  const tokens = users.map(u => u.deviceInfo.fcmToken).filter(Boolean);
  if (tokens.length === 0) {
    console.log('No push tokens found.');
    process.exit(0);
  }

  console.log('Sending', tokens.length, 'push notification(s) via FCM...');
  const result = await fcmService.sendToMultipleDevices(
    tokens,
    {
      title: 'Clutch N Gears',
      body: 'Push notifications are working! Your app is connected.',
    },
    { type: 'TEST', screen: 'notifications' }
  );

  console.log('Result:', JSON.stringify(result, null, 2));

  console.log('Done!');
  process.exit(0);
}

main().catch(e => { console.error(e); process.exit(1); });
