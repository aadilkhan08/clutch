/**
 * Push Notification Service (Firebase FCM)
 * Sends push notifications via Firebase Admin Messaging API.
 */

const admin = require("firebase-admin");
const config = require("../config");

let firebaseInitialized = false;

const ensureFirebaseApp = () => {
  if (admin.apps.length > 0) {
    firebaseInitialized = true;
    return admin.apps[0];
  }

  const serviceAccount = config.firebase.serviceAccount;
  if (!serviceAccount) {
    throw new Error(
      "Firebase service account not configured. Set FIREBASE_SERVICE_ACCOUNT_PATH or FIREBASE_SERVICE_ACCOUNT_JSON."
    );
  }

  const app = admin.initializeApp({
    credential: admin.credential.cert(serviceAccount),
  });

  firebaseInitialized = true;
  return app;
};

const getMessaging = () => {
  const app = ensureFirebaseApp();
  return admin.messaging(app);
};

/**
 * Basic FCM token sanity check.
 */
const isLikelyFcmToken = (token) => {
  if (!token || typeof token !== "string") return false;

  // Explicitly reject Expo push token format.
  if (token.startsWith("ExponentPushToken[") || token.startsWith("ExpoPushToken[")) {
    return false;
  }

  // FCM registration tokens are long opaque strings.
  return token.length > 20;
};

const normalizeDataPayload = (data = {}) =>
  Object.fromEntries(Object.entries(data).map(([k, v]) => [k, String(v)]));

/**
 * Send push notification to a single device
 * @param {string} pushToken - FCM registration token
 * @param {object} notification - { title, body, imageUrl? }
 * @param {object} data - Custom data payload
 */
const sendToDevice = async (pushToken, notification, data = {}) => {
  if (!pushToken) {
    console.warn("[Push] No push token provided");
    return { success: false, error: "No token" };
  }

  if (!isLikelyFcmToken(pushToken)) {
    console.warn(`[Push] Invalid FCM token: ${pushToken?.substring(0, 30)}...`);
    return { success: false, error: "Invalid FCM token" };
  }

  try {
    const messaging = getMessaging();

    const message = {
      token: pushToken,
      notification: {
        title: notification.title,
        body: notification.body,
      },
      data: normalizeDataPayload(data),
      android: {
        priority: "high",
        notification: {
          channelId: "default",
          sound: "default",
        },
      },
    };

    if (notification.imageUrl) {
      message.notification.imageUrl = notification.imageUrl;
      message.android.notification.imageUrl = notification.imageUrl;
    }

    const messageId = await messaging.send(message);
    console.log("[Push] Message sent successfully:", messageId);
    return { success: true, messageId };
  } catch (error) {
    console.error("[Push] Error sending message:", error.message);
    return { success: false, error: error.message };
  }
};

/**
 * Send push notification to multiple devices
 * @param {string[]} pushTokens - Array of FCM registration tokens
 * @param {object} notification - { title, body, imageUrl? }
 * @param {object} data - Custom data payload
 */
const sendToMultipleDevices = async (pushTokens, notification, data = {}) => {
  if (!pushTokens || pushTokens.length === 0) {
    return { success: false, error: "No tokens provided" };
  }

  // Filter to likely valid FCM tokens only
  const validTokens = pushTokens.filter((t) => isLikelyFcmToken(t));
  if (validTokens.length === 0) {
    console.warn("[Push] No valid FCM tokens in batch");
    return { success: false, error: "No valid tokens", successCount: 0, failureCount: pushTokens.length };
  }

  try {
    const messaging = getMessaging();
    const message = {
      tokens: validTokens,
      notification: {
        title: notification.title,
        body: notification.body,
      },
      data: normalizeDataPayload(data),
      android: {
        priority: "high",
        notification: {
          channelId: "default",
          sound: "default",
        },
      },
    };

    if (notification.imageUrl) {
      message.notification.imageUrl = notification.imageUrl;
      message.android.notification.imageUrl = notification.imageUrl;
    }

    const batchResult = await messaging.sendEachForMulticast(message);

    let successCount = 0;
    let failureCount = 0;
    for (const response of batchResult.responses) {
      if (response.success) {
        successCount++;
      } else {
        failureCount++;
        console.error("[Push] Send error:", response.error?.message || "Unknown error");
      }
    }

    console.log(
      `[Push] Multicast: ${successCount} success, ${failureCount} failed`
    );

    return {
      success: successCount > 0,
      successCount,
      failureCount: failureCount + (pushTokens.length - validTokens.length),
      responses: batchResult.responses,
    };
  } catch (error) {
    console.error("[Push] Error sending multicast:", error.message);
    return { success: false, error: error.message };
  }
};

/**
 * Send notification by topic via FCM.
 */
const sendToTopic = async (topic, notification, data = {}) => {
  if (!topic) {
    return { success: false, error: "No topic provided" };
  }

  try {
    const messaging = getMessaging();
    const message = {
      topic,
      notification: {
        title: notification.title,
        body: notification.body,
      },
      data: normalizeDataPayload(data),
      android: {
        priority: "high",
        notification: {
          channelId: "default",
          sound: "default",
        },
      },
    };

    if (notification.imageUrl) {
      message.notification.imageUrl = notification.imageUrl;
      message.android.notification.imageUrl = notification.imageUrl;
    }

    const messageId = await messaging.send(message);
    return { success: true, messageId };
  } catch (error) {
    return { success: false, error: error.message };
  }
};

/**
 * Subscribe / unsubscribe tokens to topic (FCM)
 */
const subscribeToTopic = async (tokens, topic) => {
  if (!tokens?.length || !topic) {
    return { success: false, error: "Tokens and topic are required" };
  }

  try {
    const messaging = getMessaging();
    const validTokens = tokens.filter((t) => isLikelyFcmToken(t));
    const result = await messaging.subscribeToTopic(validTokens, topic);
    return { success: true, ...result };
  } catch (error) {
    return { success: false, error: error.message };
  }
};

const unsubscribeFromTopic = async (tokens, topic) => {
  if (!tokens?.length || !topic) {
    return { success: false, error: "Tokens and topic are required" };
  }

  try {
    const messaging = getMessaging();
    const validTokens = tokens.filter((t) => isLikelyFcmToken(t));
    const result = await messaging.unsubscribeFromTopic(validTokens, topic);
    return { success: true, ...result };
  } catch (error) {
    return { success: false, error: error.message };
  }
};

// ============ Application-specific notification helpers ============

/**
 * Notify customer about job status update
 */
const notifyJobStatusUpdate = async (user, jobCard, newStatus) => {
  if (!user.deviceInfo?.fcmToken) return null;

  const statusMessages = {
    inspection: "Your vehicle is being inspected",
    "awaiting-approval": "Cost estimate ready for your approval",
    approved: "Work has been approved and will begin shortly",
    "in-progress": "Work is in progress on your vehicle",
    "quality-check": "Your vehicle is undergoing quality check",
    ready: "Your vehicle is ready for pickup!",
    delivered: "Thank you for choosing us!",
    cancelled: "Your job has been cancelled",
  };

  return sendToDevice(
    user.deviceInfo.fcmToken,
    {
      title: `Job ${jobCard.jobNumber} Update`,
      body: statusMessages[newStatus] || `Status updated to ${newStatus}`,
    },
    {
      type: "JOB_STATUS_UPDATE",
      jobCardId: jobCard._id.toString(),
      status: newStatus,
    }
  );
};

/**
 * Notify customer about cost estimate
 */
const notifyCostEstimate = async (user, jobCard, estimatedAmount) => {
  if (!user.deviceInfo?.fcmToken) return null;

  return sendToDevice(
    user.deviceInfo.fcmToken,
    {
      title: "Cost Estimate Ready",
      body: `Estimated cost for ${jobCard.vehicleSnapshot?.vehicleNumber}: ₹${estimatedAmount}. Tap to approve.`,
    },
    {
      type: "COST_ESTIMATE",
      jobCardId: jobCard._id.toString(),
      amount: estimatedAmount.toString(),
    }
  );
};

/**
 * Notify customer about vehicle ready for pickup
 */
const notifyVehicleReady = async (user, jobCard) => {
  if (!user.deviceInfo?.fcmToken) return null;

  return sendToDevice(
    user.deviceInfo.fcmToken,
    {
      title: "Vehicle Ready! 🎉",
      body: `Your ${jobCard.vehicleSnapshot?.brand} ${jobCard.vehicleSnapshot?.model} is ready for pickup.`,
    },
    {
      type: "VEHICLE_READY",
      jobCardId: jobCard._id.toString(),
    }
  );
};

/**
 * Notify mechanic about new job assignment
 */
const notifyMechanicAssignment = async (mechanic, jobCard) => {
  if (!mechanic.deviceInfo?.fcmToken) return null;

  return sendToDevice(
    mechanic.deviceInfo.fcmToken,
    {
      title: "New Job Assigned",
      body: `Job ${jobCard.jobNumber} - ${jobCard.vehicleSnapshot?.brand} ${jobCard.vehicleSnapshot?.model}`,
    },
    {
      type: "JOB_ASSIGNED",
      jobCardId: jobCard._id.toString(),
    }
  );
};

/**
 * Notify admin about customer approval
 */
const notifyAdminApproval = async (adminTokens, jobCard) => {
  if (!adminTokens || adminTokens.length === 0) return null;

  return sendToMultipleDevices(
    adminTokens,
    {
      title: "Customer Approved",
      body: `Job ${jobCard.jobNumber} approved. Work can begin.`,
    },
    {
      type: "JOB_APPROVED",
      jobCardId: jobCard._id.toString(),
    }
  );
};

/**
 * Notify about payment received
 */
const notifyPaymentReceived = async (user, payment) => {
  if (!user.deviceInfo?.fcmToken) return null;

  return sendToDevice(
    user.deviceInfo.fcmToken,
    {
      title: "Payment Confirmed",
      body: `Payment of ₹${payment.amount} received. Thank you!`,
    },
    {
      type: "PAYMENT_RECEIVED",
      paymentId: payment._id.toString(),
      amount: payment.amount.toString(),
    }
  );
};

/**
 * Notify about appointment reminder
 */
const notifyAppointmentReminder = async (user, appointment) => {
  if (!user.deviceInfo?.fcmToken) return null;

  const date = new Date(appointment.scheduledDate);
  const formattedDate = date.toLocaleDateString("en-IN", {
    weekday: "short",
    month: "short",
    day: "numeric",
  });

  return sendToDevice(
    user.deviceInfo.fcmToken,
    {
      title: "Appointment Reminder",
      body: `Your service appointment is scheduled for ${formattedDate} at ${appointment.timeSlot}`,
    },
    {
      type: "APPOINTMENT_REMINDER",
      appointmentId: appointment._id.toString(),
    }
  );
};

/**
 * Notify admin about new appointment
 */
const notifyNewAppointment = async (adminTokens, appointment) => {
  if (!adminTokens || adminTokens.length === 0) return null;

  return sendToMultipleDevices(
    adminTokens,
    {
      title: "New Appointment",
      body: `New booking for ${appointment.vehicleSnapshot?.brand || "Vehicle"
        }`,
    },
    {
      type: "NEW_APPOINTMENT",
      appointmentId: appointment._id.toString(),
    }
  );
};

/**
 * Notify admin about rescheduled appointment
 */
const notifyAppointmentRescheduled = async (adminTokens, appointment, previousSchedule) => {
  if (!adminTokens || adminTokens.length === 0) return null;

  const prevDate = new Date(previousSchedule.date).toLocaleDateString("en-IN");
  const newDate = new Date(appointment.scheduledDate).toLocaleDateString("en-IN");

  return sendToMultipleDevices(
    adminTokens,
    {
      title: "Appointment Rescheduled",
      body: `Appointment ${appointment.appointmentNumber} rescheduled from ${prevDate} to ${newDate}`,
    },
    {
      type: "APPOINTMENT_RESCHEDULED",
      appointmentId: appointment._id.toString(),
    }
  );
};

module.exports = {
  sendToDevice,
  sendToMultipleDevices,
  sendToTopic,
  subscribeToTopic,
  unsubscribeFromTopic,
  // App-specific helpers
  notifyJobStatusUpdate,
  notifyCostEstimate,
  notifyVehicleReady,
  notifyMechanicAssignment,
  notifyAdminApproval,
  notifyPaymentReceived,
  notifyAppointmentReminder,
  notifyNewAppointment,
  notifyAppointmentRescheduled,
};
