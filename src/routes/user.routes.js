import { Router } from 'express';
import { registerUser, 
    loginUser, 
    logoutUser, 
    refreshAccessToken, 
    changeCurrentPassword, 
    getCurrentUser, 
    updateAccountDetails, 
    updateUserAvatar, 
    updateUserCoverImage,
    resetUserPassword
} from '../controllers/user.controller.js';

import { upload } from '../middlewares/multer.middleware.js';
import { verifyJWT } from '../middlewares/auth.middleware.js';
import {
    clearWatchHistory,
    getWatchHistory,
    recordWatchHistory,
    removeVideoFromWatchHistory,
} from '../controllers/watchHistory.controller.js';


const router = Router();

router.route("/register").post(upload.fields([
    { name: "avatar", maxCount: 1 },
    { name: "coverImage", maxCount: 1 }
]), registerUser);

router.route("/login").post(loginUser);

//secure routes
router.route("/logout").post( verifyJWT, logoutUser);

router.route("/refresh-token").post(refreshAccessToken);

router.route("/change-password").patch(verifyJWT, changeCurrentPassword);
router.route("/reset-password").post(verifyJWT, resetUserPassword);

router.route("/current-user").get(verifyJWT, getCurrentUser);
router.route("/update-account").patch(verifyJWT, updateAccountDetails);

// Keep watch-history reads and changes scoped to the signed-in user.
router.route("/watch-history").get(verifyJWT, getWatchHistory).delete(verifyJWT, clearWatchHistory);
router.route("/watch-history/:videoId")
    .post(verifyJWT, recordWatchHistory)
    .delete(verifyJWT, removeVideoFromWatchHistory);

router.route("/avatar").patch(verifyJWT, upload.single("avatar"), updateUserAvatar);
router.route("/cover-image").patch(verifyJWT, upload.single("coverImage"), updateUserCoverImage);


export default router;
