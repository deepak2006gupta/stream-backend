import { asyncHandler } from "../utils/asyncHandler.js";
import jwt from "jsonwebtoken";
import { ApiError } from "../utils/ApiError.js";
import { User } from "../models/user.model.js";

export const verifyJWT = asyncHandler(async (req, res, next) => {
   try{
        const token = req.cookies?.accessToken || req.header("Authorization")?.replace("Bearer ", "")

        if(!token) {
            throw new ApiError(401, "Unauthorized: No token provided");
        }

        const decodedToken = jwt.verify(token, process.env.ACCESS_TOKEN_SECRET)

        const user = await User.findById(decodedToken?._id).select("-password -refreshToken")

        if(!user) {
            throw new ApiError(401, "Unauthorized: Invalid Access token");
        }

        req.user = user;
        next();
    }catch (error) {
        throw new ApiError(401, error?.message || "Unauthorized: Invalid Access token");
    }

})

// Attach a valid signed-in user when present while keeping public video reads anonymous.
export const optionalJWT = asyncHandler(async (req, res, next) => {
    const token = req.cookies?.accessToken
        || req.header("Authorization")?.replace("Bearer ", "");

    if (!token) return next();

    let decodedToken;
    try {
        decodedToken = jwt.verify(token, process.env.ACCESS_TOKEN_SECRET);
    } catch {
        throw new ApiError(401, "Unauthorized: Invalid access token");
    }

    const user = await User.findById(decodedToken?._id).select("-password -refreshToken");
    if (!user) throw new ApiError(401, "Unauthorized: Invalid access token");

    req.user = user;
    return next();
});
