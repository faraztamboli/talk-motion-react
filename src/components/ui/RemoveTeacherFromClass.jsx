import React, { useState } from "react";
import { Form, Input } from "antd";
import AccessibleModal from "../accessibility/AccessibleModal";
import useMessageApi from "../../hooks/useMessageApi";

const CollectionCreateForm = (props) => {
  const [form] = Form.useForm();

  return (
    <AccessibleModal
      open={props.open}
      title="Remove Teacher from classroom"
      destroyOnClose
      okText="Remove"
      cancelText="Cancel"
      onCancel={props.onCancel}
      onOk={() => {
        form
          .validateFields()
          .then((values) => {
            form.resetFields();
            props.onCreate(values);
          })
          .catch((info) => {
            console.log("Validate Failed:", info);
          });
      }}
    >
      <Form
        form={form}
        layout="vertical"
        name="form_in_modal"
        initialValues={{ modifier: "public" }}
      >
        <Form.Item
          name="username"
          label="Username"
          rules={[
            {
              required: true,
              message: "Please input the username of teacher!",
            },
          ]}
        >
          <Input />
        </Form.Item>
      </Form>
    </AccessibleModal>
  );
};

const App = (props) => {
  const [open, setOpen] = useState(false);
  const { contextHolder, showMessage } = useMessageApi();
  const { removeTeacherFromClass, classroomId, setLoading } = props;

  function onCreate(values) {
    console.log(values);
    setLoading(true);

    removeTeacherFromClass(classroomId, values.username)
      .then((res) => {
        console.log(res);
        setLoading(false);
        showMessage("success", "Teacher removed from classroom!");
      })
      .catch((err) => {
        console.log(err);
        setLoading(false);
        showMessage("error", "something went wrong!");
      });

    setOpen(false);
  }

  return (
    <>
      {contextHolder}
      <div>
        <div
          style={{ width: "100%" }}
          onClick={() => {
            setOpen(true);
          }}
        >
          Remove Teacher
        </div>
        <CollectionCreateForm
          open={open}
          onCreate={onCreate}
          onCancel={() => {
            setOpen(false);
          }}
        />
      </div>
    </>
  );
};

export default App;
