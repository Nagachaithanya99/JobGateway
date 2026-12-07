// backend/src/routes/company/company.meta.routes.js
import express from "express";
import requireAuth from "../../middleware/requireAuth.js";
import requireUser from "../../middleware/requireUser.js";
import requireRole from "../../middleware/requireRole.js";
import { getCompanyHeaderCounts } from "../../controllers/company/company.meta.controller.js";

const router = express.Router();

/**
 * GET /api/company/header-counts
 * Used by CompanyNavbar: notifications + messages counts
 */
router.get(
  "/header-counts",
  requireAuth,
  requireUser,
  requireRole("company"),
  getCompanyHeaderCounts,
);

export default router;
