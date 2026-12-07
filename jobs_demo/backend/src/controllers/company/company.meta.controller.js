import Company from "../../models/Company.js";
import Notification from "../../models/Notification.js";

export const getCompanyHeaderCounts = async (req, res) => {
  try {
    const company = await Company.findOne({ ownerUserId: req.user?._id })
      .select("_id")
      .lean();
    if (!company) return res.json({ notifications: 0, messages: 0 });

    const notifications = await Notification.countDocuments({
      companyId: company._id,
      read: false,
    });

    return res.json({ notifications, messages: 0 });
  } catch (error) {
    // Header badges are non-critical; a lookup failure should not break the
    // interview workspace or return a server error to the navbar poller.
    console.warn("Could not load company header counts:", error?.message || error);
    return res.json({ notifications: 0, messages: 0 });
  }
};
