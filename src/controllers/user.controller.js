import { asyncHandler } from '../utils/asyncHandler.js';
import { ApiError } from '../utils/ApiError.js';
import { User } from '../models/user.model.js';
import { uploadToCloudinary, deleteLocalFile } from '../utils/FileUpload.js';
import { ApiResponse } from '../utils/ApiResponse.js';
import jwt from 'jsonwebtoken';

// Keep refresh-token persistence errors visible instead of masking them as token errors.
const GenerateAccessAndRefreshToken = async (userId) => {
    const user = await User.findById(userId);

    if (!user) {
        throw new ApiError(404, "User not found");
    }

    const accessToken = user.generateAccessToken();
    const refreshToken = user.generateRefreshToken();
    user.refreshToken = refreshToken;
    await user.save({ validateBeforeSave: false });

    return { accessToken, refreshToken };
};

// Keep cookie policy consistent across login, refresh, and logout.
const authCookieOptions = {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
};

// Enforce the account password length before bcrypt hashes a new password.
const validatePassword = (password, fieldName = "Password") => {
    if (typeof password !== "string" || password.length < 8) {
        throw new ApiError(400, `${fieldName} must be at least 8 characters`);
    }
};

// Remove any Multer files when registration exits before Cloudinary takes ownership.
const cleanRegistrationUploads = (req) => {
    for (const files of Object.values(req.files || {})) {
        for (const file of files) deleteLocalFile(file.path);
    }
};

const registerUser = asyncHandler(async (req, res) => {
    /*steps to registeruser:
    1.get user details from user
    2.validate user details
    3.cherck if user already exists(unsername/email)
    4.check for images and avatar
    5.upload images,avatar to cloudinary and check
    6.create user object - create entry in database
    7.remove password and refresh token from user object
    8.check if user created successfully
    9.send response to user
    */

    //user details from user
    const { username, email, fullname, password } = req.body || {};
    const normalizedUsername = typeof username === "string" ? username.trim().toLowerCase() : "";
    const normalizedEmail = typeof email === "string" ? email.trim().toLowerCase() : "";
    const normalizedFullname = typeof fullname === "string" ? fullname.trim() : "";

    //validate user details
    // Reject absent and whitespace-only required fields before querying MongoDB.
    if ([normalizedFullname, normalizedUsername, normalizedEmail, password].some((value) => typeof value !== "string" || !value.trim())) {
        cleanRegistrationUploads(req);
        throw new ApiError(400, "All fields are required");
    }
    try {
        validatePassword(password);
    } catch (error) {
        cleanRegistrationUploads(req);
        throw error;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
        cleanRegistrationUploads(req);
        throw new ApiError(400, "A valid email address is required");
    }

    //check user exit
    const userExists = await User.findOne({
        $or: [{ username: normalizedUsername }, { email: normalizedEmail }]
    })

    if(userExists){
        //delete local files if user already exists
        const avatarLocalPath = req.files?.avatar?.[0]?.path
        const coverImageLocalPath = req.files?.coverImage?.[0]?.path

        // Remove uploaded temp files when registration stops at duplicate detection.
        if(avatarLocalPath){
            deleteLocalFile(avatarLocalPath)
        }

        if(coverImageLocalPath){
            deleteLocalFile(coverImageLocalPath)
        }

        //throw error   
        throw new ApiError(409, "User with email or username already exists");

    }

    //check for images and avatar
    // Cover images are optional; both file lookups must tolerate missing fields.
    const avatarLocalPath = req.files?.avatar?.[0]?.path

    const coverImageLocalPath = req.files?.coverImage?.[0]?.path

    if(!avatarLocalPath){
        cleanRegistrationUploads(req);
        throw new ApiError(400, "Avatar image is required");
    }

    //upload images to cloudinary and check
    const avatar = await uploadToCloudinary(avatarLocalPath);
    // Only upload the cover image when the client supplied one.
    const coverImage = coverImageLocalPath
        ? await uploadToCloudinary(coverImageLocalPath)
        : null;

    if(!(avatar?.secure_url || avatar?.url)){
        throw new ApiError(400, "Avatar image is required");
    }

    //create user object - create entry in database
    const user = await User.create({
        username: normalizedUsername,
        email: normalizedEmail,
        fullname: normalizedFullname,
        password,
        avatar: avatar.secure_url || avatar.url,
        coverImage: coverImage?.secure_url || coverImage?.url || "",

    });

    //check if user created successfully and remove password and refresh token from user object
    const createdUser = await User.findById(user._id).select(
        "-password -refreshToken"
    )
    if(!createdUser){
        console.error("Error while creating user", user)
        throw new ApiError(500, "Error while creating user");
    }
    //console response to user
    //send response to user
    return res.status(201).json(
            new ApiResponse(201, "User registered successfully", createdUser),
        
    );

});

const loginUser = asyncHandler(async (req,res) =>{
/*steps to loginuser:
1.get user details from user{
    username,email,password,captchaToken
    }
2.get username or email
2.2 get captchaToken and verify it
3.check if user exists
4.validate password
5.generate access token and refresh token
6.send secure cookie with refresh token
*/

    const { username, email, password } = req.body || {};

    const hasUsername = typeof username === "string" && Boolean(username.trim());
    const hasEmail = typeof email === "string" && Boolean(email.trim());
    if (!hasUsername && !hasEmail) {
        throw new ApiError(400, "Username or email is required");
    }

    // Password validation prevents bcrypt from receiving a missing value.
    validatePassword(password);

    // Query by the supplied identifier only and normalize case consistently.
    const user = await User.findOne(hasUsername
        ? { username: username.trim().toLowerCase() }
        : { email: email.trim().toLowerCase() });

    if(!user){
        throw new ApiError(404, "User not found");
    }

    const isPasswordValid = await user.isPasswordValid(password);

    if(!isPasswordValid){
        throw new ApiError(401, "Invalid password");
    }
    
    const { accessToken, refreshToken } = await GenerateAccessAndRefreshToken(user._id)

    const logeduser = await User.findById(user._id).select("-password -refreshToken")
    if (!logeduser) {
        throw new ApiError(404, "User not found");
    }

    const cookieOptions = authCookieOptions;
    console.log("User logged in successfully", logeduser.username)
    return res
    .status(200)
    .cookie("accessToken",accessToken,cookieOptions)
    .cookie("refreshToken",refreshToken,cookieOptions)
    .json(
        new ApiResponse(200, "User logged in successfully", { user: logeduser })
    )
    
});

const logoutUser = asyncHandler(async (req, res) => {
    await User.findByIdAndUpdate(
        req.user?._id, {
            $unset: { refreshToken: 1 }
        },
        {returnDocument: "after"},
    );
    const cookieOptions = authCookieOptions;
    console.log("User logged out successfully", req.user.username || req.user.email)
    return res.status(200)
    .clearCookie("accessToken", cookieOptions)
    .clearCookie("refreshToken", cookieOptions)
    .json(
        new ApiResponse(
            200,
            "User logged out successfully",
            {}
        )
    )

});

const refreshAccessToken = asyncHandler(async (req, res) => {
    const incomingRefreshToken = req.cookies?.refreshToken || req.body?.refreshToken

    if(!incomingRefreshToken){
        throw new ApiError(401, "Unauthorised request: No refresh token provided");
    }
    let decodedToken;
    try {
        decodedToken = jwt.verify(incomingRefreshToken, process.env.REFRESH_TOKEN_SECRET);
    } catch {
        throw new ApiError(401, "Invalid refresh token");
    }

    const user = await User.findById(decodedToken._id);
    if (!user || user.refreshToken !== incomingRefreshToken) {
        throw new ApiError(401, "Invalid refresh token");
    }

    const { accessToken, refreshToken } = await GenerateAccessAndRefreshToken(user._id);
    return res
        .status(200)
        .cookie("accessToken", accessToken, authCookieOptions)
        .cookie("refreshToken", refreshToken, authCookieOptions)
        .json(new ApiResponse(200, "Access token refreshed successfully", {}));

})

const changeCurrentPassword = asyncHandler(async (req, res) => {
    const { oldPassword, newPassword } = req.body || {};
    // Validate both password inputs before comparing or hashing them.
    validatePassword(oldPassword, "Current password");
    validatePassword(newPassword, "New password");

    const user = await User.findById(req.user?._id);

    if(!user){
        throw new ApiError(404, "User not found");
    }

    const isPasswordValid = await user.isPasswordValid(oldPassword);

    if(!isPasswordValid){
        throw new ApiError(401, "Invalid old password");
    }

    if (oldPassword === newPassword) {
        throw new ApiError(400, "New password must be different from the current password");
    }

    user.password = newPassword;
    await user.save();
    console.log("Password changed successfully", user.username)

    return res.status(200).json(
        new ApiResponse(
            200,
            "Password changed successfully",
            {}
        )
    )


})

const getCurrentUser = asyncHandler(async (req, res) => {
    const user = await User.findById(req.user._id).select("-password -refreshToken");

    if(!user){
        throw new ApiError(404, "User not found");
    }

    console.log("Current user fetched successfully", user.username || user.email)
    return res.status(200).json(
        new ApiResponse(
            200,
            "Current user fetched successfully",
            user
        )
    )

})

const updateAccountDetails = asyncHandler(async (req, res) => {
    const { fullname, email } = req.body || {};
    const updates = {};

    // Accept only provided, non-empty account fields and normalize email casing.
    if (fullname !== undefined) {
        if (typeof fullname !== "string" || !fullname.trim()) {
            throw new ApiError(400, "Full name must be a non-empty string");
        }
        updates.fullname = fullname.trim();
    }

    if (email !== undefined) {
        if (typeof email !== "string" || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
            throw new ApiError(400, "A valid email address is required");
        }
        updates.email = email.trim().toLowerCase();
    }

    if (Object.keys(updates).length === 0) {
        throw new ApiError(400, "At least one field (fullname, email) is required to update account details");
    }

    const user = await User.findByIdAndUpdate(
        req.user?._id,
        { $set: updates },
        { returnDocument: "after", runValidators: true }
    ).select("-password -refreshToken");

    if(!user){
        throw new ApiError(404, "User not found");
    }

    console.log("Current user account details updated successfully", user.username || user.email)
    return res.status(200).json(
        new ApiResponse(
            200,
            "Account details updated successfully",
            user
        )
    )


})

const updateUserAvatar = asyncHandler(async (req, res) => {
    const avatarLocalPath = req.file?.path;

    if(!avatarLocalPath){
        throw new ApiError(400, "Avatar image is required");
    }
    const avatar = await uploadToCloudinary(avatarLocalPath);

    if(!(avatar?.secure_url || avatar?.url)){
        throw new ApiError(400, "Avatar image is not uploaded successfully");
    }

    const user = await User.findByIdAndUpdate(
        req.user?._id,
        { $set: { avatar: avatar.secure_url || avatar.url } },
        { returnDocument: "after" }
        ).select("-password -refreshToken");

    if(!user){
        throw new ApiError(404, "User not found");
    }

    console.log("Current user avatar updated successfully", user.username || user.email)
    return res.status(200).json(
        new ApiResponse(
            200,
            "Current user avatar updated successfully",
            user
        )
    )

})

const updateUserCoverImage = asyncHandler(async (req, res) => {
    const coverImageLocalPath = req.file?.path;

    if(!coverImageLocalPath){
        throw new ApiError(400, "Cover image is required");
    }
    const coverImage = await uploadToCloudinary(coverImageLocalPath);
    if(!(coverImage?.secure_url || coverImage?.url)){
        throw new ApiError(400, "Cover image is not uploaded successfully");
    }

    const user = await User.findByIdAndUpdate(
        req.user?._id,
        { $set: { coverImage: coverImage.secure_url || coverImage.url } },
        { returnDocument: "after" }
    ).select("-password -refreshToken");
    if(!user){
        throw new ApiError(404, "User not found");
    }

    console.log("Current user cover image updated successfully", user.username || user.email)
    return res.status(200).json(
        new ApiResponse(
            200,
            "Current user cover image updated successfully",
            user
        )
    )
})

const captchaVerification = asyncHandler(async (req, res) => {
    const { captchaToken } = req.body;
    const secretKey = process.env.RECAPTCHA_SECRET_KEY;
    const verifyUrl = `https://www.google.com/recaptcha/api/siteverify?secret=${secretKey}&response=${captchaToken}`;
    const response = await fetch(verifyUrl, {
        method: "POST",
    });
    const data = await response.json();
    if (data.success) {
        return res.status(200).json({
            success: true,
            message: "Captcha verification successful"
        });
    } else {
        return res.status(400).json({
            success: false,
            message: "Captcha verification failed"
        });
    }
});


const resetUserPassword = asyncHandler(async (req, res) => {
    const { password } = req.body || {};
    // Apply the same minimum password rule to authenticated password resets.
    validatePassword(password, "New password");
    const user = await User.findById(req.user?._id);

    if(!user){
        throw new ApiError(404, "User not found");
    }

    user.password = password;
    await user.save();

    const updatedUser = await User.findById(req.user?._id).select("-password -refreshToken");

    console.log("Current user password reset successfully", user.username || user.email)
    return res.status(200).json(
        new ApiResponse(
            200,
            "Current user password reset successfully",
            updatedUser
        )
    )
})

export { 
    registerUser, 
    loginUser, 
    logoutUser, 
    refreshAccessToken, 
    changeCurrentPassword,
    getCurrentUser,
    updateAccountDetails,
    updateUserAvatar,
    updateUserCoverImage,
    captchaVerification,
    resetUserPassword
};
