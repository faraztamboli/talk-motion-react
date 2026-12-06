import React, { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Alert, Button, Card, Col, Form, Input, Row, Select, Typography } from "antd";
import { MailOutlined } from "@ant-design/icons";
import { useTranslation } from "react-i18next";
import MetaDecorator from "../components/MetaDecorator";
import { contactUsDetails } from "../data/PageDetails";
import { SUPPORT_EMAIL, TOPICS, sendContactMessage } from "../features/help/sendContactMessage";

const { TextArea } = Input;

/**
 * Get help: a short form that reaches a person by e-mail. Works signed out, because the
 * forgotten-password page sends people here when the reset e-mail can't be sent.
 */
export default function ContactUs(props) {
  const { t } = useTranslation();
  const [form] = Form.useForm();
  const [params] = useSearchParams();
  const [sending, setSending] = useState(false);
  const [result, setResult] = useState(null); // { ok: true, email } | { ok: false }

  const startTopic = TOPICS.some((x) => x.value === params.get("topic")) ? params.get("topic") : undefined;

  const onFinish = async (values) => {
    setSending(true);
    setResult(null);
    const { emailed } = await sendContactMessage(values, { page: params.get("from") || undefined });
    setSending(false);
    if (emailed) {
      setResult({ ok: true, email: values.email.trim() });
      form.resetFields();
    } else {
      setResult({ ok: false });
    }
  };

  const { title, description } = contactUsDetails;
  const pad = props.collapsedWidth === 0 ? 8 : 24;

  return (
    <>
      <MetaDecorator title={title} description={description} />
      <div style={{ padding: pad }} className="layout-bg mh-100vh">
        <Row justify="center">
          <Col xs={24} sm={22} md={18} lg={14} xl={11}>
            <Card style={{ marginTop: 24 }}>
              <Typography.Title level={2} style={{ marginTop: 0 }}>
                {t("help.title", "Get help")}
              </Typography.Title>
              <Typography.Paragraph style={{ fontSize: 16 }}>
                {t("help.lead", "Tell us what happened. We write back to the e-mail address you give.")}
              </Typography.Paragraph>
              <Typography.Paragraph style={{ fontSize: 16 }}>
                <MailOutlined aria-hidden="true" /> {t("help.orEmail", "You can also e-mail us at")}{" "}
                <Typography.Text strong copyable>
                  {SUPPORT_EMAIL}
                </Typography.Text>
              </Typography.Paragraph>

              {result?.ok && (
                <Alert
                  type="success"
                  showIcon
                  role="status"
                  style={{ marginBottom: 16 }}
                  message={t("help.sent", "Sent. We'll write back to {{email}}.", { email: result.email })}
                />
              )}
              {result && !result.ok && (
                <Alert
                  type="error"
                  showIcon
                  role="alert"
                  style={{ marginBottom: 16 }}
                  message={t("help.failed", "We couldn't send your message.")}
                  description={t("help.failedHow", "Please e-mail us at {{address}} instead.", { address: SUPPORT_EMAIL })}
                />
              )}

              <Form
                form={form}
                layout="vertical"
                size="large"
                requiredMark={false}
                initialValues={{ topic: startTopic }}
                onFinish={onFinish}
              >
                <Form.Item
                  name="name"
                  label={t("help.name", "Your name")}
                  rules={[{ required: true, whitespace: true, message: t("help.nameNeeded", "Please type your name.") }]}
                >
                  <Input autoComplete="name" />
                </Form.Item>
                <Form.Item
                  name="email"
                  label={t("help.email", "Your e-mail")}
                  extra={t("help.emailWhy", "We only use it to answer you.")}
                  rules={[
                    { required: true, message: t("help.emailNeeded", "Please type your e-mail address.") },
                    { type: "email", message: t("help.emailBad", "That doesn't look like an e-mail address.") },
                  ]}
                >
                  <Input type="email" autoComplete="email" />
                </Form.Item>
                <Form.Item
                  name="topic"
                  label={t("help.topic", "What is it about?")}
                  rules={[{ required: true, message: t("help.topicNeeded", "Please choose one.") }]}
                >
                  <Select options={TOPICS.map((x) => ({ value: x.value, label: t(`help.topics.${x.value}`, x.label) }))} />
                </Form.Item>
                <Form.Item
                  name="message"
                  label={t("help.message", "What happened?")}
                  rules={[{ required: true, whitespace: true, message: t("help.messageNeeded", "Please tell us what happened.") }]}
                >
                  <TextArea rows={6} maxLength={2000} showCount />
                </Form.Item>
                <Form.Item style={{ marginBottom: 0 }}>
                  <Button type="primary" htmlType="submit" loading={sending} block>
                    {t("help.send", "Send message")}
                  </Button>
                </Form.Item>
              </Form>
            </Card>
          </Col>
        </Row>
      </div>
    </>
  );
}
