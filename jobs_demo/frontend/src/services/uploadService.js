import api from "./api.js";

/**
 * Upload Resume
 * POST /api/upload/resume
 */
export const uploadResume = async (file) => {
  const formData = new FormData();
  formData.append("file", file);

  return api.post("/upload/resume", formData, {
    headers: { "Content-Type": undefined },
  });
};

export const uploadMessageAttachment = async (file) => {
  const formData = new FormData();
  formData.append("file", file);

  return api.post("/upload/message-attachment", formData, {
    headers: { "Content-Type": undefined },
  });
};

export const uploadContentImage = async (file) => {
  const formData = new FormData();
  formData.append("file", file);

  return api.post("/upload/content-image", formData, {
    headers: { "Content-Type": undefined },
  });
};

export const uploadCompanyLogo = async (file) => {
  const formData = new FormData();
  formData.append("file", file);

  return api.post("/upload/company-logo", formData, {
    headers: { "Content-Type": undefined },
  });
};

export const uploadStudentAvatar = async (file) => {
  const formData = new FormData();
  formData.append("file", file);

  return api.post("/upload/student-avatar", formData, {
    headers: { "Content-Type": undefined },
  });
};

export const uploadAdMedia = async (file) => {
  const formData = new FormData();
  formData.append("file", file);

  return api.post("/upload/ad-media", formData, {
    headers: { "Content-Type": undefined },
  });
};

export const uploadAdMediaFromUrl = async (url) => {
  return api.post("/upload/ad-media/link", { url });
};

export const uploadSocialMedia = async (file) => {
  const formData = new FormData();
  formData.append("file", file);

  return api.post("/upload/social-media", formData, {
    headers: { "Content-Type": undefined },
  });
};

const uploadService = {
  uploadResume,
  uploadMessageAttachment,
  uploadContentImage,
  uploadCompanyLogo,
  uploadStudentAvatar,
  uploadAdMedia,
  uploadAdMediaFromUrl,
  uploadSocialMedia,
};

export default uploadService;
