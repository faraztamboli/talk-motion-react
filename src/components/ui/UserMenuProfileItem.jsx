import React from "react";
import { Avatar, Button, Image } from "antd";
import { useDispatch, useSelector } from "react-redux";
import { MdCameraAlt } from "react-icons/md";
import Upload from "antd/es/upload/Upload";
import useProfile from "../../hooks/useProfile";
import userIcon from "../../media/images/user-icon.jpg";
import { setProfileImg } from "../../app/features/userSlice";
import { pictureUrl } from "../../features/account/picture";

export default function UserMenuProfileItem(props) {
  const { uploadProfilePic, getUserProfile } = useProfile();
  const username = useSelector((state) => state.user.username);
  const name = useSelector((state) => state.user.name);
  const { profileImg } = useSelector((state) => state.user);

  const dispatch = useDispatch();

  const { showMessage, setUserProfile } = props;

  const uploadProps = {
    name: "uploadpic",
    showUploadList: false,
    accept: "image/*",
    async onChange(info) {
      console.log(info);
      uploadProfilePic(info.fileList[0].originFileObj)
        .then((res) => {
          console.log(res);
          showMessage("success", "Profile Picture Updated!");
          getUserProfile()
            .then((res) => {
              console.log(res);
              dispatch(setProfileImg(res.sm_img));
              setUserProfile(res);
            })
            .catch((err) => console.log(err));
        })
        .catch((err) => {
          console.log(err);
          showMessage("error", "Cannot Update Profile");
        });
    },
  };

  return (
    <>
      <div
        className="menu-content d-flex align-items-center px-3 w-100p"
        style={{ display: "flex", alignItems: "center", marginBottom: ".5rem" }}
      >
        <div
          className="symbol symbol-50px me-5 flex flex-column flex-center-center"
          style={{ marginRight: "1rem" }}
        >
          <Avatar
            src={<Image src={pictureUrl(profileImg) || userIcon} fallback={userIcon} preview={false} />}
            size={
              props.size === "small"
                ? { xs: 32, sm: 42, md: 45, lg: 48, xl: 50, xxl: 55 }
                : { xs: 42, sm: 72, md: 80, lg: 92, xl: 95, xxl: 100 }
            }
          />
          {props.from === "drawer" ? null : (
            <Upload {...uploadProps}>
              <Button
                className="mt-1 layout-bg no-border"
                size="small"
                icon={<MdCameraAlt color="gray" size={20} />}
              />
            </Upload>
          )}
        </div>
        <div className="d-flex flex-column">
          <div
            className="fw-border d-flex align-items-center fs-5"
            style={{
              fontWeight: 600,
              fontSize: "var(--tm-font-16)",
              color: "#111827",
            }}
          >
            {name || username || "TalkMotion user"}
          </div>
          <p
            href="/"
            className="fw-bold text-muted text-hover-primary fs-7"
            style={{ color: "#4b5563", margin: 0 }}
          >
            {username || ""}
          </p>
        </div>
      </div>
    </>
  );
}
