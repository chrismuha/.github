import json
import unittest
from unittest.mock import Mock
from make_attention_workflow import render, TARGET
from attention_email import build_alert, deliver, KINDS

ENV = dict(MAIL_FROM='from@example.org', MAIL_TO='to@example.org', MAIL_PASSWORD='fixture',
           ALERT_ROWS='[["example","quality",42]]', PREVIEW='true')


class AlertTests(unittest.TestCase):
    def test_workflow(self):
        self.assertEqual(render(), TARGET.read_text())

    def test_links(self):
        for kind, (_, path) in KINDS.items():
            body = build_alert(dict(ENV, ALERT_ROWS=json.dumps([['example', kind, 42]])))
            self.assertIn('https://github.com/chrismuha/example/' + path + '/42', body.get_content())

    def test_invalid_input(self):
        for row in [['../other','merge',2],['a','x',1],['a','review','bad']]:
            with self.assertRaises((KeyError, ValueError)):
                build_alert(dict(ENV, ALERT_ROWS=json.dumps([row])))

    def test_preview_and_submission(self):
        send = Mock()
        deliver(ENV, send)
        send.assert_not_called()
        deliver(dict(ENV, PREVIEW='false'), send)
        send.assert_called_once()
        self.assertEqual(send.call_args.args[0]['To'], ENV['MAIL_TO'])
